"""Run the private broker and all its guests in one transient 8 GiB host cgroup."""

import argparse
import json
import os
from pathlib import Path
import re
import stat
import sys
import uuid


MEMORY_LIMIT = 8 * 1024**3
CGROUP_FS = Path('/sys/fs/cgroup')
UNIT = re.compile(r'alunza-standby-[0-9a-f]{32}\.scope')


def scope_path(proc_cgroup, unit):
    if not UNIT.fullmatch(unit):
        raise ValueError('invalid standby scope name')
    for line in proc_cgroup.splitlines():
        if line.startswith('0::/'):
            group = Path(line[3:])
            if group.name == unit and '..' not in group.parts:
                return group
    raise ValueError('broker is outside its standby scope')


def memory_observation(group):
    ceiling = int((group / 'memory.max').read_text())
    swap = int((group / 'memory.swap.max').read_text())
    if ceiling != MEMORY_LIMIT or swap != 0:
        raise ValueError('standby scope requires 8 GiB and zero swap')
    return {
        'maxBytes': ceiling,
        'swapMaxBytes': swap,
        'currentBytes': int((group / 'memory.current').read_text()),
        'peakBytes': int((group / 'memory.peak').read_text()),
        'events': {key: int(count) for key, count in
                   (line.split() for line in (group / 'memory.events').read_text().splitlines())},
    }


def write_receipt(path, value):
    if not path.is_absolute() or path.parent.resolve(strict=True) != path.parent:
        raise ValueError('real absolute receipt directory required')
    info = path.parent.stat()
    if info.st_uid != os.getuid() or stat.S_IMODE(info.st_mode) & 0o077:
        raise ValueError('private receipt directory required')
    # A second launch cannot silently replace the recorded owner of this scope.
    with path.open('x', encoding='utf-8') as stream:
        json.dump(value, stream)
        stream.write('\n')
        stream.flush()
        os.fsync(stream.fileno())


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--receipt', required=True, type=Path)
    parser.add_argument('--inside', metavar='UNIT')
    parser.add_argument('command', nargs=argparse.REMAINDER)
    args = parser.parse_args()
    command = args.command
    if len(command) < 2 or command[0] != '--' or not Path(command[1]).is_absolute():
        parser.error('pass -- followed by an absolute executable and its arguments')
    command = command[1:]
    os.umask(0o077)
    if args.inside:
        path = scope_path(Path('/proc/self/cgroup').read_text(), args.inside)
        memory = memory_observation(CGROUP_FS / path.relative_to('/'))
        write_receipt(args.receipt, {'unit': args.inside, 'cgroup': str(path),
                                    'brokerPid': os.getpid(), **memory})
        os.execve(command[0], command, {'PATH': '/usr/local/bin:/usr/bin:/bin', 'LANG': 'C', 'LC_ALL': 'C'})

    unit = 'alunza-standby-' + uuid.uuid4().hex + '.scope'
    runner = '/usr/bin/systemd-run'
    runtime = Path('/run/user') / str(os.getuid())
    if runtime.resolve(strict=True) != runtime or runtime.stat().st_uid != os.getuid():
        raise ValueError('private user manager unavailable')
    os.execve(runner, [
        runner, '--quiet', '--user', '--scope', '--collect', '--unit=' + unit,
        '--property=MemoryMax=' + str(MEMORY_LIMIT), '--property=MemorySwapMax=0',
        '--', sys.executable, '-I', '-B', str(Path(__file__).resolve()),
        '--receipt', str(args.receipt), '--inside', unit, '--', *command,
    ], {'PATH': '/usr/bin:/bin', 'LANG': 'C', 'XDG_RUNTIME_DIR': str(runtime),
        'DBUS_SESSION_BUS_ADDRESS': 'unix:path=' + str(runtime / 'bus')})


if __name__ == '__main__':
    main()
