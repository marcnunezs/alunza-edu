"""Independent guardian for one new KVM guest, one UUID and at most one admission."""
import json
import os
from pathlib import Path
import re
import selectors
import shutil
import signal
import socket
import stat
import struct
import subprocess
import sys
import time

import broker_base as base
from broker import virtio_args
from protocol import BODY_LIMIT, Rejected, durable_json, encoded, parse_json, private_directory, require, uuid_value


HERE = Path(__file__).resolve().parent
TTL = 60
PORT = 'org.alunza.admission.v1'
VIRGIN_PREFIX = b'ALUNZA_STANDBY '


def now_ms():
    return time.time_ns() // 1_000_000


def owned_paths(descriptor):
    state = private_directory(descriptor.parent)
    boot = descriptor.name.removeprefix('virgin-').removesuffix('.json')
    require(uuid_value(boot) and descriptor.name == f'virgin-{boot}.json', 'INVALID_VIRGIN_IDENTITY')
    desc = parse_json(descriptor.read_bytes())
    require(desc['bootId'] == boot, 'INVALID_VIRGIN_IDENTITY')
    scratch = private_directory(Path(desc['scratch']))
    return state, desc, scratch / ('execution-' + boot)


def vm_args(fds, boot):
    command = virtio_args(fds, boot)
    field = command.index('-fw_cfg') + 1
    require(command[field] == 'name=opt/alunza/request,file=request.json', 'UNKNOWN_BOOT_CONFIGURATION')
    command[field] = 'name=opt/alunza/standby,file=virgin.json'
    return [*command, '-chardev', 'socket,id=admission,path=admit.sock,server=on,wait=off',
            '-device', f'virtserialport,chardev=admission,name={PORT},bus=receiptbus.0,nr=2']


def wait_virgin(proc, expected, deadline, cancelled=lambda: False):
    pending = bytearray()
    with selectors.DefaultSelector() as selected:
        selected.register(proc.stdout, selectors.EVENT_READ)
        while time.monotonic() < deadline:
            require(not cancelled(), 'STANDBY_CANCELLED')
            if not selected.select(min(.1, max(0, deadline - time.monotonic()))):
                continue
            data = os.read(proc.stdout.fileno(), 2048)
            require(data, 'STANDBY_OUTPUT_CLOSED')
            pending.extend(data)
            require(len(pending) < 4096, 'STANDBY_FRAME_TOO_LARGE')
            if b'\n' in pending:
                line, _, rest = pending.partition(b'\n')
                require(not rest and line.startswith(VIRGIN_PREFIX), 'STANDBY_FRAME_REJECTED')
                require(parse_json(bytes(line[len(VIRGIN_PREFIX):].rstrip(b'\r')), 4096) == expected, 'STANDBY_IDENTITY_REJECTED')
                return
    raise Rejected('STANDBY_READY_TIMEOUT')


def identity(pid):
    return {'pid': pid, 'ticks': base.start_ticks(pid), 'bootId': base.boot_identity()}


def wait_request(work, descriptor, parent_fd, ttl):
    while time.monotonic() < ttl - 2:
        require(not base.exited(parent_fd) and not descriptor.with_suffix('.stop').exists(), 'STANDBY_CANCELLED')
        request = work / 'request.json'
        if request.exists():
            return parse_json(request.read_bytes(), BODY_LIMIT)
        time.sleep(.01)
    raise Rejected('STANDBY_EXPIRED')


def validate_handoff(admission, virgin, state, ttl):
    for key in ('bootId', 'context', 'sourceDigest', 'bundleSha256', 'bundleManifestSha256', 'capsuleImageId', 'runtime'):
        require(admission[key] == virgin[key], 'STANDBY_ADMISSION_MISMATCH')
    require(uuid_value(admission['executionId']) and uuid_value(admission['creationId']), 'STANDBY_ADMISSION_ID')
    record = parse_json((state / ('record-' + admission['executionId'] + '.json')).read_bytes())
    expected = {'executionId': admission['executionId'], 'creationId': admission['creationId'],
                'resourceId': virgin['bootId'], 'context': virgin['context']}
    require(record['state'] == 'STARTING' and record['resource'] == expected, 'STANDBY_NOT_DISPATCHED')
    prepared = record['prepared']
    require(admission['normalDeadlineEpochMs'] == prepared['normalDeadlineMs']
            and admission['cleanupDeadlineEpochMs'] == prepared['cleanupDeadlineMs']
            and admission['inputSha256'] == prepared['inputSha256'], 'STANDBY_AUTHORITY_MISMATCH')
    now, wall = time.monotonic(), now_ms()
    normal = now + (prepared['normalDeadlineMs'] - wall) / 1000
    cleanup = now + (prepared['cleanupDeadlineMs'] - wall) / 1000
    require(now < normal < cleanup <= ttl, 'STANDBY_AUTHORITY_EXPIRED')
    return expected, normal, cleanup


def connected_port(path, proc):
    info = path.lstat()
    require(stat.S_ISSOCK(info.st_mode) and info.st_uid == os.getuid(), 'STANDBY_SOCKET_IDENTITY')
    channel = socket.socket(socket.AF_UNIX, socket.SOCK_STREAM)
    try:
        channel.connect(str(path))
        pid, uid, _ = struct.unpack('3i', channel.getsockopt(socket.SOL_SOCKET, socket.SO_PEERCRED, 12))
        require(pid == proc.pid and uid == os.getuid(), 'STANDBY_QEMU_PEER')
        return channel
    except BaseException:
        channel.close()
        raise


def guardian(descriptor, fds, broker_fd):
    os.umask(0o077)
    state, desc, work = owned_paths(descriptor)
    boot = desc['bootId']
    root = state / ('run-' + boot)
    artifact = lambda suffix: root.with_suffix('.' + suffix + '.json')
    born, ttl = desc['bornMonotonic'], desc['bornMonotonic'] + TTL
    require(time.monotonic() < ttl - 2, 'STANDBY_EXPIRED')
    for fd in fds.values():
        base.seals_ok(fd)
    durable_json(artifact('guardian'), identity(os.getpid()))
    own_pidfd = os.pidfd_open(os.getpid())
    try:
        subprocess.Popen([sys.executable, '-B', str(HERE / 'broker.py'), '_watchdog', str(own_pidfd),
                          str(os.getpgrp()), str(ttl)], pass_fds=(own_pidfd,), env=base.ENV,
                         stdin=subprocess.DEVNULL, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL,
                         start_new_session=True)
    finally:
        os.close(own_pidfd)
    proc = channel = receipt = qmp = resource = None
    cleanup, failure, handed_at = ttl, None, None
    for sig in (signal.SIGTERM, signal.SIGINT):
        signal.signal(sig, base.terminate_guardian)
    try:
        require(not base.exited(broker_fd), 'STANDBY_PARENT_GONE')
        work.mkdir(mode=0o700, exist_ok=False)
        virgin = desc['virgin']
        durable_json(work / 'virgin.json', virgin)
        for source, dest in [('root.img', 'os.qcow2'), ('docker-store.img', 'store.qcow2')]:
            subprocess.run(['qemu-img', 'create', '-q', '-f', 'qcow2', '-o', 'backing_fmt=raw',
                            '-b', '/proc/self/fd/' + str(fds[source]), dest], cwd=work, pass_fds=tuple(fds.values()),
                           env=base.ENV, check=True, timeout=max(.01, ttl - time.monotonic() - 2),
                           stdin=subprocess.DEVNULL, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
        proc = subprocess.Popen([sys.executable, '-B', str(HERE / 'broker.py'), '_qemu', str(os.getpid()), *vm_args(fds, boot)],
                                cwd=work, pass_fds=tuple(fds.values()), env=base.ENV, stdin=subprocess.DEVNULL,
                                stdout=subprocess.PIPE, stderr=subprocess.PIPE)
        durable_json(artifact('qemu'), identity(proc.pid))
        ready_deadline = min(born + 15, ttl - 2)
        qmp = base.confirm_qmp(work, proc, boot, ready_deadline)
        channel = connected_port(work / 'admit.sock', proc)
        expected = {'event':'ready', 'bootId':boot, 'kitManifestSha256':virgin['context']['kitManifestSha256'],
                    'guestSha256':virgin['context']['guestSha256']}
        wait_virgin(proc, expected, ready_deadline, lambda: base.exited(broker_fd) or descriptor.with_suffix('.stop').exists())
        durable_json(artifact('ready'), {'bootId':boot, 'readyEpochMs':now_ms(), 'qemu':qmp,
                                        'noAdmission':True, 'guestAttestation':expected})
        admission = wait_request(work, descriptor, broker_fd, ttl)
        resource, normal, cleanup = validate_handoff(admission, virgin, state, ttl)
        receipt = base.Receipt(admission)
        frame = encoded(admission)
        require(0 < len(frame) <= BODY_LIMIT, 'STANDBY_ADMISSION_LIMIT')
        channel.settimeout(max(.001, normal - time.monotonic()))
        handed_at = now_ms()
        durable_json(artifact('handoff'), {'bootId':boot, 'executionId':resource['executionId'],
                     'creationId':resource['creationId'], 'inputSha256':admission['inputSha256'], 'beginEpochMs':handed_at})
        channel.sendall(struct.pack('!I', len(frame)) + frame)
        base.capture(proc, receipt, normal, cleanup)
    except (Rejected, OSError, ValueError, KeyError, TypeError, subprocess.SubprocessError) as error:
        failure = str(error) if isinstance(error, Rejected) and re.fullmatch(r'[A-Z0-9_]+', str(error)) else 'STANDBY_GUARDIAN_FAILED'
    finally:
        for sig in (signal.SIGTERM, signal.SIGINT):
            signal.signal(sig, signal.SIG_IGN)
        if channel is not None:
            channel.close()
        reaped = proc is None
        try:
            if proc is not None:
                if proc.poll() is None:
                    proc.kill()
                proc.wait(timeout=max(.01, ttl - time.monotonic()))
                reaped = proc.returncode is not None
                proc.stdout.close()
                proc.stderr.close()
            if reaped and work.exists():
                require(work.parent == Path(desc['scratch']) and work.name == 'execution-' + boot
                        and not work.is_symlink(), 'STANDBY_SCRATCH_IDENTITY')
                shutil.rmtree(work)
        except (OSError, Rejected, subprocess.SubprocessError):
            failure = 'STANDBY_RETIREMENT_UNCONFIRMED'
        clean = reaped and not work.exists()
        ended = now_ms()
        if resource is not None:
            success = clean and time.monotonic() <= cleanup and receipt is not None and receipt.clean and receipt.result is not None
            evidence = {'bootId':boot, 'executionId':resource['executionId'], 'creationId':resource['creationId'],
                        **{key:resource['context'][key] for key in ('hostId','brokerGeneration','kitManifestSha256','image','runnerVersion')},
                        'qemu':qmp, 'envelope':receipt.envelope if receipt else None, 'capsulesClean':bool(receipt and receipt.clean),
                        'qemuReaped':reaped, 'overlaysAbsent':not work.exists()}
            response = {'result':receipt.result if receipt else None, 'resource':resource, 'cleanupVerified':clean,
                        'vmEvidence':evidence}
            durable_json(artifact('result'), {'state':'CLOSED','response':response,
                'failure':failure or (None if success else 'STANDBY_RESULT_INCOMPLETE'), 'qemuStarted':proc is not None,
                'completeMs':max(0, ended - admission['createdAtEpochMs'])})
        durable_json(artifact('retired'), {'bootId':boot, 'endedEpochMs':ended, 'lifetimeMs':(time.monotonic()-born)*1000,
                     'qemuStarted':proc is not None, 'qemuReaped':reaped, 'overlaysAbsent':not work.exists(),
                     'clean':clean, 'failure':failure, 'handoffEpochMs':handed_at})


if __name__ == '__main__':
    guardian(Path(sys.argv[1]), json.loads(sys.argv[2]), int(sys.argv[3]))
