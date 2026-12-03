"""Bind the single stopped vCPU to a physical core reserved by its guardian."""
import atexit
import fcntl
import json
import os
from pathlib import Path
import stat

from protocol import require, durable_json


def core_candidates(allowed, topology):
    cores = {}
    for cpu in sorted(allowed):
        base = topology / f'cpu{cpu}' / 'topology'
        pair = tuple(int((base / name).read_text()) for name in ('physical_package_id', 'core_id'))
        require(all(value >= 0 for value in pair), 'CPU_TOPOLOGY_UNKNOWN')
        cores.setdefault(pair, cpu)
    require(len(cores) >= 6, 'INSUFFICIENT_PHYSICAL_CORES')
    return sorted(cores.items())[2:6]


def bind_vcpu(reply, proc, boot_id, state):
    require(isinstance(reply, list) and len(reply) == 1, 'GUEST_CPU_MISMATCH')
    tid = reply[0].get('thread-id')
    require(type(tid) is int and tid > 0 and (Path('/proc') / str(proc.pid) / 'task' / str(tid)).is_dir(),
            'QEMU_THREAD_UNVERIFIED')
    for (package, core), cpu in core_candidates(os.sched_getaffinity(tid), Path('/sys/devices/system/cpu')):
        lock = state / f'cpu-{package}-{core}.lock'
        fd = os.open(lock, os.O_CREAT | os.O_RDWR | os.O_NOFOLLOW | os.O_CLOEXEC, 0o600)
        try:
            info = os.fstat(fd)
            require(stat.S_ISREG(info.st_mode) and info.st_uid == os.getuid() and info.st_nlink == 1
                    and stat.S_IMODE(info.st_mode) == 0o600, 'UNSAFE_CORE_RESERVATION')
            try:
                fcntl.flock(fd, fcntl.LOCK_EX | fcntl.LOCK_NB)
            except BlockingIOError:
                continue
            if previous_qemu_alive(state, package, core):
                continue
            os.sched_setaffinity(tid, {cpu})
            require(proc.poll() is None and os.sched_getaffinity(tid) == {cpu}, 'VCPU_PLACEMENT_UNVERIFIED')
            durable_json(state / ('run-' + boot_id + '.placement.json'),
                         {'bootId': boot_id, 'qemuPid': proc.pid, 'vcpuTid': tid, 'cpu': cpu,
                          'packageId': package, 'coreId': core})
            # This dedicated guardian exits after reaping its only QEMU.
            atexit.register(os.close, fd)
            fd = None
            return
        finally:
            if fd is not None:
                os.close(fd)
    require(False, 'NO_PHYSICAL_CORE_AVAILABLE')


def previous_qemu_alive(state, package, core):
    host_boot = Path('/proc/sys/kernel/random/boot_id').read_text().strip()
    for path in state.glob('run-*.placement.json'):
        placed = json.loads(path.read_bytes())
        if (placed['packageId'], placed['coreId']) != (package, core):
            continue
        identity = json.loads((state / ('run-' + placed['bootId'] + '.qemu.json')).read_bytes())
        require(identity['pid'] == placed['qemuPid'], 'UNCERTAIN_CORE_OWNER')
        try:
            fields = (Path('/proc') / str(identity['pid']) / 'stat').read_text().rsplit(')', 1)[1].split()
        except (ProcessLookupError, FileNotFoundError):
            continue
        if identity['bootId'] == host_boot and int(fields[19]) == identity['ticks'] and fields[0] != 'Z':
            return True
    return False
