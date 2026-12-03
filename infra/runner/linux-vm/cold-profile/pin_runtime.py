"""Install a separate, core-bound V3 guardian runtime from its measured sources."""
import argparse
import hashlib
import os
from pathlib import Path
import shutil


PINNED = {
    'broker_base.py': '9d6b71d6ad75f50b43faaa538c786b132dd35ada49be10c869d3a6d00c168a17',
    'broker.py': 'd865ce1ed3249ded4c8215605e63f515ce870475015db6e8ec1a0e59046047d6',
    'firmware_broker.py': 'c9a40e5ebb46f8fbf8c3d69b39a8998b0bad2ee36673cd07e870847a4f221b4e',
    'slots_broker.py': '784a14da703b7687500310b9d651b6b30b3ae50f364407222a4377371a523dfd',
    'protocol.py': 'e82eb1715a22eec535688e30bbf8b7772b97dcebbf7aa251e9940b2607b7488d',
}


def derive_guardian(data):
    if hashlib.sha256(data).hexdigest() != PINNED['broker_base.py']:
        raise ValueError('Unrecognized guardian')
    code = data.decode()
    edits = {
        'def confirm_qmp(work, proc, boot_id, deadline):': 'def confirm_qmp(work, proc, boot_id, deadline, state):',
        "require(len(command('query-cpus-fast')) == 1, 'GUEST_CPU_MISMATCH')":
            "from cpu_placement import bind_vcpu\n            bind_vcpu(command('query-cpus-fast'), proc, boot_id, state)",
        "confirm_qmp(work, proc, resource['resourceId'], normal)":
            "confirm_qmp(work, proc, resource['resourceId'], normal, Path(state['qemuIdentity']).parent)",
    }
    for old, new in edits.items():
        if code.count(old) != 1:
            raise ValueError('Unexpected guardian source')
        code = code.replace(old, new)
    compile(code, 'broker_base.py', 'exec')
    return code.encode()


def install(source, destination):
    os.umask(0o077)
    for name, expected in PINNED.items():
        if hashlib.sha256((source / name).read_bytes()).hexdigest() != expected:
            raise ValueError('Unrecognized V3 runtime')
    destination.mkdir(mode=0o700, exist_ok=False)
    for name in PINNED:
        if name == 'broker_base.py':
            (destination / name).write_bytes(derive_guardian((source / name).read_bytes()))
        else:
            shutil.copyfile(source / name, destination / name)
    shutil.copyfile(Path(__file__).with_name('cpu_placement.py'), destination / 'cpu_placement.py')


if __name__ == '__main__':
    cli = argparse.ArgumentParser(description=__doc__)
    cli.add_argument('--source', required=True, type=Path)
    cli.add_argument('--out', required=True, type=Path)
    args = cli.parse_args()
    install(args.source, args.out)
