"""Private broker for a bounded inventory of fresh single-use standby guests."""
import argparse
import datetime
import json
import os
from pathlib import Path
import selectors
import shutil
import signal
import stat
import subprocess
import sys
import time
import uuid

import broker_base as base
from bounded_host import CGROUP_FS, memory_observation, scope_path
from protocol import (Rejected, durable_json, hash_value, identity, input_value, parse_json,
                      private_directory, require, uuid_value)
from slots_broker import GUEST_BYTES, HOST_RESERVE_BYTES, available_memory, check_host
from standby_guardian import HERE, TTL, now_ms


def iso(epoch_ms):
    return datetime.datetime.fromtimestamp(epoch_ms / 1000, datetime.timezone.utc).isoformat()


class StandbyBroker(base.Broker):
    def __init__(self, kit, expected, state, scratch, host_id, slots, maximum, expires):
        check_host(slots, kit, expected)
        require(slots == 4 and 4 <= maximum <= 80 and now_ms() < expires * 1000 <= now_ms() + 1_800_000,
                'INVALID_CAMPAIGN_BOUNDS')
        super().__init__(kit, expected, state, scratch, host_id)
        require(self.kit.manifest.get('coldProfile') == 'standby-single-use-virtio-v1', 'STANDBY_KIT_REQUIRED')
        self.maximum, self.expires = maximum, expires
        self.children = {}
        self.stop_pool = False
        self.parent_fd = os.pidfd_open(os.getpid())
        self.births = {}
        for path in self.state_dir.glob('virgin-*.json'):
            desc = parse_json(path.read_bytes())
            boot = desc['bootId']
            require(uuid_value(boot) and path.name == f'virgin-{boot}.json' and desc['scratch'] == str(self.scratch)
                    and desc['virgin']['bootId'] == boot, 'INVALID_VIRGIN_RECORD')
            self.births[boot] = desc

    def artifact(self, boot, suffix):
        require(uuid_value(boot), 'INVALID_VIRGIN_IDENTITY')
        return self.state_dir / ('run-' + boot + '.' + suffix + '.json')

    def descriptor(self, boot):
        return self.state_dir / ('virgin-' + boot + '.json')

    def paths(self, boot):
        return {'work':str(self.scratch / ('execution-' + boot)), 'scratch':str(self.scratch),
                'terminal':str(self.artifact(boot, 'result')), 'guardianIdentity':str(self.artifact(boot,'guardian')),
                'qemuIdentity':str(self.artifact(boot,'qemu'))}

    def alive(self, boot):
        child = self.children.get(boot)
        if child is not None and child.poll() is None:
            return True
        if child is not None:
            child.wait()
            del self.children[boot]
        identity_path = self.artifact(boot,'guardian')
        if identity_path.exists():
            who = parse_json(identity_path.read_bytes())
            fd = base.identified_pidfd(who['pid'], who['ticks'], who['bootId'])
            if fd is not None:
                try:
                    return not base.exited(fd)
                finally:
                    os.close(fd)
        return False

    def retirement(self, boot):
        path = self.artifact(boot, 'retired')
        if not path.exists():
            return None
        out = parse_json(path.read_bytes())
        require(out['bootId'] == boot, 'RETIRED_IDENTITY_MISMATCH')
        return out

    def claimants(self):
        bound = {}
        for record in self.records.values():
            boot = record['resource']['resourceId']
            if boot:
                require(boot in self.births and boot not in bound, 'AMBIGUOUS_VIRGIN_CLAIM')
                bound[boot] = record
        return bound

    def pool_view(self):
        bound = self.claimants()
        items = []
        for boot, desc in self.births.items():
            terminal = self.retirement(boot)
            ready_path = self.artifact(boot,'ready')
            ready = parse_json(ready_path.read_bytes()) if ready_path.exists() else None
            if terminal is not None:
                phase = 'RETIRED' if terminal['clean'] and terminal['qemuReaped'] and terminal['overlaysAbsent'] else 'UNCERTAIN'
            elif not self.alive(boot):
                phase = 'UNCERTAIN'
            elif boot in bound:
                claim = bound[boot]
                limit = claim['prepared']['normalDeadlineMs' if claim['state'] == 'PREPARED' else 'cleanupDeadlineMs']
                phase = 'CLAIMED' if claim['state'] in ('PREPARED','STARTING') and now_ms() < limit else 'UNCERTAIN'
            elif ready and ready['noAdmission'] is True and ready['bootId'] == boot:
                phase = 'READY'
            else:
                phase = 'BOOTING'
            join = bound.get(boot, {})
            items.append({'bootId':boot,'wave':desc['wave'],'campaignId':desc['campaignId'],'generation':desc['virgin']['context']['brokerGeneration'],
                          'bornEpochMs':desc['bornEpochMs'], 'bornMonotonic':desc['bornMonotonic'],
                          'readyEpochMs':ready['readyEpochMs'] if ready else None, 'state':phase,
                          'executionId':join.get('resource',{}).get('executionId')})
        return items

    def eligible(self, rows, required_until=None):
        if self.stop_pool or any(row['state'] == 'UNCERTAIN' for row in rows):
            return []
        now = time.monotonic()
        need = 40 if required_until is None else (required_until - now_ms()) / 1000
        if time.time() + need + 1 >= self.expires:
            return []
        return [row for row in rows if row['state'] == 'READY' and row['generation'] == self.context['brokerGeneration']
                and now + need + 1 < row['bornMonotonic'] + TTL]

    def capacity(self):
        rows = self.pool_view()
        if any(row['state'] == 'UNCERTAIN' for row in rows):
            return 'UNCERTAIN'
        return 'READY' if self.eligible(rows) else 'BUSY'

    def spawn(self, campaign, wave):
        boot = str(uuid.uuid4())
        virgin = {'schemaVersion':1,'bootId':boot,'context':self.context,
                  **{key:self.kit.manifest[key] for key in ('sourceDigest','bundleSha256','bundleManifestSha256','capsuleImageId','runtime')}}
        desc = {'bootId':boot,'bornEpochMs':now_ms(),'bornMonotonic':time.monotonic(),'scratch':str(self.scratch),
                'campaignId':campaign,'wave':wave,'virgin':virgin}
        path = self.descriptor(boot)
        durable_json(path, desc)
        self.births[boot] = desc
        self.children[boot] = subprocess.Popen([sys.executable,'-B',str(HERE / 'standby_guardian.py'),
                str(path),json.dumps(self.kit.fds),str(self.parent_fd)], pass_fds=(*self.kit.fds.values(),self.lock_fd,self.parent_fd),
                env=base.ENV, start_new_session=True, stdin=subprocess.DEVNULL, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
        return boot

    def prime(self, request):
        require(set(request) == {'campaignId','wave'} and uuid_value(request['campaignId'])
                and type(request['wave']) is int and 1 <= request['wave'] <= 20, 'PRIME_FIELDS')
        with self.lock:
            rows = self.pool_view()
            require(not self.stop_pool and time.time() + TTL < self.expires, 'POOL_WINDOW_CLOSED')
            require(not any(r['state'] == 'UNCERTAIN' for r in rows), 'POOL_UNCERTAIN')
            current = [r for r in rows if r['generation'] == self.context['brokerGeneration']]
            require(all(r['campaignId'] == request['campaignId'] and r['generation'] == self.context['brokerGeneration']
                        for r in rows), 'CAMPAIGN_ALREADY_STARTED_OR_DIFFERENT')
            group = [r for r in current if r['wave'] == request['wave']]
            if group:
                require(len(group) == 4, 'INCOMPLETE_PRIME')
                return {'bootIds':[r['bootId'] for r in group], 'generation':self.context['brokerGeneration']}
            require(all(r['state'] == 'RETIRED' for r in rows), 'POOL_STILL_OCCUPIED')
            require(len(rows) + 4 <= self.maximum and request['wave'] == len(rows)//4 + 1,
                    'POOL_BUDGET_OR_ORDER')
            require(available_memory() >= 4 * GUEST_BYTES + HOST_RESERVE_BYTES, 'HOST_MEMORY_INSUFFICIENT')
            self.kit.check()
            boots = [self.spawn(request['campaignId'], request['wave']) for _ in range(4)]
            return {'bootIds':boots,'generation':self.context['brokerGeneration']}

    def prepare(self, value):
        require(set(value) == {'executionId','creationId','context','normalDeadlineMs','cleanupDeadlineMs','inputSha256'},
                'PREPARE_FIELDS')
        identity(value, resource=False)
        require(value['context'] == self.context and hash_value(value['inputSha256']), 'PREPARE_CONTEXT')
        now = now_ms()
        require(type(value['normalDeadlineMs']) is int and type(value['cleanupDeadlineMs']) is int
                and now < value['normalDeadlineMs'] <= now + 30_000
                and value['cleanupDeadlineMs'] == value['normalDeadlineMs'] + 10_000, 'DEADLINE_REJECTED')
        existing = self.records.get(value['executionId'])
        if existing:
            require(self.refresh(existing)['state'] == 'PREPARED' and existing['prepared'] == value, 'ADMISSION_ALREADY_USED')
            return {'resourceId':existing['resource']['resourceId'], 'context':self.context}
        choices = self.eligible(self.pool_view(), value['cleanupDeadlineMs'])
        require(choices, 'BROKER_BUSY_OR_UNCERTAIN')
        self.kit.check()
        boot = min(choices, key=lambda item:(item['bornMonotonic'],item['bootId']))['bootId']
        resource = {'executionId':value['executionId'],'creationId':value['creationId'],'resourceId':boot,'context':self.context}
        self.save({'state':'PREPARED','resource':resource,'prepared':value,'claimedEpochMs':now_ms(),**self.paths(boot)})
        return {'resourceId':boot,'context':self.context}

    def refresh(self, record):
        super().refresh(record)
        boot = record['resource']['resourceId']
        if boot and record['state'] != 'CLOSED':
            retired = self.retirement(boot)
            if retired and retired['clean']:
                # A bound guest can retire before receiving its admission. Once
                # known to be gone, its UUID is permanently consumed.
                record.update(state='CLOSED',recoveryCleanupVerified=True)
                self.save(record)
        return record

    def start(self, value):
        require(set(value) == {'executionId','creationId','resourceId','context','inputJson'}, 'START_FIELDS')
        with self.lock:
            record = self.resolve(value)
            require(value['context'] == self.context, 'STALE_BROKER_GENERATION')
            prepared = record['prepared']
            input_value(value['inputJson'], value['executionId'], prepared['inputSha256'])
            if record['state'] == 'CLOSED' and record.get('terminalData'):
                return self.completed(record)
            require(record['state'] == 'PREPARED' and not self.stop_pool, 'ADMISSION_ALREADY_USED')
            now = now_ms()
            require(now < prepared['normalDeadlineMs'] and now < self.expires * 1000, 'ADMISSION_EXPIRED')
            self.kit.check()
            boot = record['resource']['resourceId']
            desc = self.births[boot]
            require(self.alive(boot) and self.retirement(boot) is None and
                    time.monotonic() + (prepared['cleanupDeadlineMs'] - now) / 1000 < desc['bornMonotonic'] + TTL,
                    'VIRGIN_NOT_AVAILABLE')
            record.update(state='STARTING', startEpochMs=now)
            self.save(record)
            admission = {**desc['virgin'], 'executionId':value['executionId'],'creationId':value['creationId'],
                         'maxAdmissions':1,'ttlMs':60_000,'createdAtEpochMs':prepared['normalDeadlineMs'] - 30_000,
                         'normalDeadlineEpochMs':prepared['normalDeadlineMs'],'cleanupDeadlineEpochMs':prepared['cleanupDeadlineMs'],
                         'inputJson':value['inputJson'],'inputSha256':prepared['inputSha256']}
            work = private_directory(Path(record['work']))
            require(work.parent == self.scratch and work.name == 'execution-' + boot and not (work/'request.json').exists(),
                    'STANDBY_HANDOFF_ALREADY_USED')
            durable_json(work/'request.json', admission)
        while now_ms() < prepared['cleanupDeadlineMs']:
            with self.lock:
                self.refresh(record)
                if record.get('terminalData'):
                    return self.completed(record)
                require(record['state'] == 'STARTING' and self.alive(boot), 'GUARDIAN_INTERRUPTED')
            time.sleep(.01)
        raise Rejected('VM_RESULT_DEADLINE')

    def request_stop(self, boot):
        self.descriptor(boot).with_suffix('.stop').touch(mode=0o600,exist_ok=True)
        p = self.artifact(boot,'guardian')
        if p.exists() and not self.retirement(boot):
            who = parse_json(p.read_bytes())
            base.stop_pid(who['pid'],who['ticks'],signal.SIGTERM,who['bootId'])

    def cleanup(self, value):
        require(set(value) == {'executionId','creationId','resourceId','context'}, 'CLEANUP_FIELDS')
        with self.lock:
            record = self.resolve(value,create=True)
            if record['state'] == 'CLOSED':
                try:
                    return self.proof(record)
                except Rejected:
                    return self.recover_bound(record)
            boot = record['resource']['resourceId']
            record['state'] = 'RETIRING'
            self.save(record)
            self.request_stop(boot)
        deadline = time.monotonic() + 9
        while time.monotonic() < deadline:
            with self.lock:
                self.refresh(record)
                if record['state'] == 'CLOSED':
                    return self.proof(record)
                if not self.alive(boot):
                    return self.recover_bound(record)
            time.sleep(.025)
        raise Rejected('CLEANUP_UNCONFIRMED')

    def recover_bound(self, record):
        require(not self.alive(record['resource']['resourceId']), 'GUARDIAN_STILL_ACTIVE')
        self.reap_known(record['resource']['resourceId'])
        proof = self.recover_retirement(record)
        boot = record['resource']['resourceId']
        self.mark_recovery(boot)
        return proof

    def reap_known(self, boot):
        path = self.artifact(boot,'qemu')
        if not path.exists():
            return
        who = parse_json(path.read_bytes())
        fd = base.identified_pidfd(who['pid'],who['ticks'],who['bootId'])
        if fd is None:
            return
        try:
            if not base.exited(fd):
                signal.pidfd_send_signal(fd,signal.SIGKILL)
                with selectors.DefaultSelector() as select:
                    select.register(fd,selectors.EVENT_READ)
                    require(select.select(2),'RECOVERY_PROCESS_STILL_ACTIVE')
        finally:
            os.close(fd)

    def mark_recovery(self, boot):
        durable_json(self.artifact(boot,'retired'), {'bootId':boot, 'endedEpochMs':now_ms(), 'lifetimeMs':None,
            'qemuStarted':self.artifact(boot,'qemu').exists(), 'qemuReaped':True,'overlaysAbsent':True,
            'clean':True,'handoffEpochMs':None,'failure':'GUARDIAN_LOST_RECOVERED'})

    def recover_unbound(self, boot):
        require(not self.alive(boot), 'GUARDIAN_STILL_ACTIVE')
        self.reap_known(boot)
        work = self.scratch / ('execution-' + boot)
        require(not work.is_symlink(), 'RECOVERY_PATH_REJECTED')
        # After guardian loss identify by UID, exact UUID and cwd, including
        # the short interval between fork/exec and publishing the QEMU PID.
        for task in Path('/proc').glob('[0-9]*'):
            try:
                if task.stat().st_uid != os.getuid():
                    continue
                args = (task/'cmdline').read_bytes().split(b'\0')
                if not any(args[i:i+2] == [b'-uuid', boot.encode()] for i in range(len(args)-1)):
                    continue
                require((task/'cwd').resolve(strict=True) == work,'RECOVERY_PROCESS_CWD_MISMATCH')
                pid = int(task.name)
                ticks = base.start_ticks(pid)
                fd = base.identified_pidfd(pid,ticks)
                if fd is not None:
                    try:
                        signal.pidfd_send_signal(fd, signal.SIGKILL)
                        with selectors.DefaultSelector() as select:
                            select.register(fd, selectors.EVENT_READ)
                            require(select.select(2), 'RECOVERY_PROCESS_STILL_ACTIVE')
                    finally:
                        os.close(fd)
            except (FileNotFoundError,ProcessLookupError):
                continue
        if work.exists():
            shutil.rmtree(work)
        require(not work.exists(),'RECOVERY_OVERLAYS_PRESENT')
        self.mark_recovery(boot)

    def drain(self):
        with self.lock:
            self.stop_pool = True
            for row in self.pool_view():
                if row['state'] != 'RETIRED':
                    self.request_stop(row['bootId'])
        deadline = time.monotonic() + 10
        while time.monotonic() < deadline:
            with self.lock:
                rows = self.pool_view()
                for row in rows:
                    boot = row['bootId']
                    if row['state'] == 'UNCERTAIN' and not self.alive(boot):
                        if row['executionId']:
                            self.recover_bound(self.records[row['executionId']])
                        else:
                            self.recover_unbound(boot)
                if all(r['state'] == 'RETIRED' for r in self.pool_view()):
                    return {'retired':len(rows),'generation':self.context['brokerGeneration']}
            time.sleep(.03)
        raise Rejected('STANDBY_DRAIN_UNCONFIRMED')

    def dispatch(self, path, value):
        if path == '/pool/prime':
            return self.prime(value)
        if path == '/pool/drain':
            require(value == {},'DRAIN_FIELDS')
            return self.drain()
        if path == '/pool':
            require(value == {},'POOL_FIELDS')
            with self.lock:
                return {'generation':self.context['brokerGeneration'],'guests':self.pool_view()}
        return super().dispatch(path,value)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    for name in ('kit','state','scratch','socket'):
        parser.add_argument('--'+name, type=Path, required=True)
    parser.add_argument('--manifest-sha256',required=True)
    parser.add_argument('--host-id',required=True)
    parser.add_argument('--slots',type=int,choices=[4],required=True)
    parser.add_argument('--maximum',type=int,required=True)
    parser.add_argument('--expires',type=int,required=True)
    args = parser.parse_args()
    os.umask(0o077)
    current_group = Path('/proc/self/cgroup').read_text()
    unified = next((line[3:] for line in current_group.splitlines() if line.startswith('0::/')), '')
    group = scope_path(current_group, Path(unified).name)
    memory_observation(CGROUP_FS / group.relative_to('/'))
    private_directory(args.socket.parent)
    require(not args.socket.exists() and not args.socket.is_symlink(),'SOCKET_EXISTS')
    broker = StandbyBroker(args.kit,args.manifest_sha256,args.state,args.scratch,args.host_id,args.slots,args.maximum,args.expires)
    with base.Server(str(args.socket),base.Handler) as server:
        server.broker = broker
        os.chmod(args.socket,0o600)
        original = args.socket.lstat()
        server.timeout = .2
        stopping = [False]
        def stop(_sig,_frame):
            stopping[0] = True
        signal.signal(signal.SIGTERM,stop)
        signal.signal(signal.SIGINT,stop)
        print(json.dumps({'status':'armed-for-operator','slots':4,'context':broker.context}),flush=True)
        try:
            while not stopping[0] and time.time() < args.expires - 12:
                server.handle_request()
        finally:
            broker.drain()
            if args.socket.is_socket():
                current = args.socket.lstat()
                if stat.S_ISSOCK(current.st_mode) and (current.st_dev,current.st_ino)==(original.st_dev,original.st_ino):
                    args.socket.unlink()
            os.close(broker.parent_fd)


if __name__ == '__main__':
    main()
