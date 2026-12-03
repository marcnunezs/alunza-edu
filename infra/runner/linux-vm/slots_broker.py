"""Opt-in host capacity for the pinned private VM protocol and its per-VM guardian."""
import argparse
import hashlib
import json
import os
from pathlib import Path
import stat
import time

from broker import Broker, Handler, Server
from protocol import ARTIFACTS, Rejected, parse_json, private_directory, require


GUEST_BYTES = 2 * 1024**3
HOST_RESERVE_BYTES = 2 * 1024**3


def available_memory():
    for line in Path('/proc/meminfo').read_text().splitlines():
        fields = line.split()
        if len(fields) == 3 and fields[0] == 'MemAvailable:' and fields[2] == 'kB':
            return int(fields[1]) * 1024
    raise Rejected('HOST_MEMORY_UNKNOWN')


def check_host(slots, kit, manifest_digest):
    require(type(slots) is int and 1 <= slots <= 4, 'HOST_SLOTS_REJECTED')
    raw = (kit / 'guest-manifest.json').read_bytes()
    require(hashlib.sha256(raw).hexdigest() == manifest_digest, 'KIT_MANIFEST_MISMATCH')
    files = parse_json(raw, 1048576)['files']
    require(set(files) == set(ARTIFACTS), 'KIT_CONTRACT_REJECTED')
    sizes = [item['bytes'] for item in files.values()]
    require(all(type(size) is int and size > 0 for size in sizes), 'KIT_FILE_METADATA')
    requested = slots * GUEST_BYTES + sum(sizes) + HOST_RESERVE_BYTES
    require(available_memory() >= requested, 'HOST_MEMORY_INSUFFICIENT')
    require(len(os.sched_getaffinity(0)) >= slots, 'HOST_CPUS_INSUFFICIENT')


class SlotBroker(Broker):
    def __init__(self, kit, expected, state, scratch, host_id, slots=1):
        check_host(slots, kit, expected)
        super().__init__(kit, expected, state, scratch, host_id)
        self.slots = slots

    def capacity(self):
        # The sole inventory lock is held by the caller, including the durable reservation.
        used = 0
        for row in self.records.values():
            self.refresh(row)
            state = row['state']
            if state == 'CLOSED':
                if not (row.get('notStarted') is True or row.get('recoveryCleanupVerified') is True or
                        row.get('terminalData', {}).get('response', {}).get('cleanupVerified') is True):
                    return 'UNCERTAIN'
                continue
            if state == 'PREPARED':
                if row['prepared']['normalDeadlineMs'] <= time.time() * 1000:
                    return 'UNCERTAIN'
            elif state != 'STARTING' or self.guardian_absent(row):
                return 'UNCERTAIN'
            used += 1
        # Include every reserved envelope. A PREPARED or lazily allocated guest
        # may still need its complete 2 GiB, even when its current RSS is small.
        if used >= self.slots or available_memory() < (used + 1) * GUEST_BYTES + HOST_RESERVE_BYTES:
            return 'BUSY'
        return 'READY'


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    for name in ('kit', 'state', 'scratch', 'socket'):
        parser.add_argument('--'+name, type=Path, required=True)
    parser.add_argument('--manifest-sha256', required=True)
    parser.add_argument('--host-id', required=True)
    parser.add_argument('--slots', type=int, choices=range(1, 5), default=1)
    args = parser.parse_args()
    os.umask(0o077)
    private_directory(args.socket.parent)
    broker = SlotBroker(args.kit, args.manifest_sha256, args.state, args.scratch, args.host_id, args.slots)
    # Fresh socket per campaign. Recovery may use a new socket with the same durable inventory.
    require(not args.socket.exists() and not args.socket.is_symlink(), 'SOCKET_EXISTS')
    with Server(str(args.socket), Handler) as server:
        server.broker = broker
        os.chmod(args.socket, 0o600)
        original = args.socket.lstat()
        print(json.dumps({'status':'ready','slots':args.slots,'context':broker.context}),flush=True)
        try:
            server.serve_forever(poll_interval=0.1)
        finally:
            if args.socket.is_socket():
                current = args.socket.lstat()
                if stat.S_ISSOCK(current.st_mode) and (current.st_dev,current.st_ino)==(original.st_dev,original.st_ino):
                    args.socket.unlink()


if __name__ == '__main__':
    try:
        main()
    except (Rejected, OSError, ValueError, KeyError, TypeError):
        raise SystemExit('LOCAL_VM_SLOT_BROKER_FAILED')
