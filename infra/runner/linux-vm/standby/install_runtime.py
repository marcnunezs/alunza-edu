"""Install the private single-use broker, retaining the five measured V3 modules."""
import argparse
import hashlib
import json
import os
from pathlib import Path
import stat


V3 = {
    "broker_base.py": "9d6b71d6ad75f50b43faaa538c786b132dd35ada49be10c869d3a6d00c168a17",
    "broker.py": "d865ce1ed3249ded4c8215605e63f515ce870475015db6e8ec1a0e59046047d6",
    "firmware_broker.py": "c9a40e5ebb46f8fbf8c3d69b39a8998b0bad2ee36673cd07e870847a4f221b4e",
    "slots_broker.py": "784a14da703b7687500310b9d651b6b30b3ae50f364407222a4377371a523dfd",
    "protocol.py": "e82eb1715a22eec535688e30bbf8b7772b97dcebbf7aa251e9940b2607b7488d",
}
STANDBY = ("bounded_host.py", "standby_guardian.py", "standby_host.py")
HERE = Path(__file__).resolve().parent


def read_module(path):
    fd = os.open(path, os.O_RDONLY | os.O_NOFOLLOW | os.O_NONBLOCK)
    with os.fdopen(fd, "rb") as stream:
        info = os.fstat(fd)
        if not stat.S_ISREG(info.st_mode) or info.st_nlink != 1 or not 0 < info.st_size <= 1048576:
            raise ValueError("Invalid runtime module: " + path.name)
        data = stream.read(info.st_size + 1)
        if len(data) != info.st_size:
            raise ValueError("Runtime module changed: " + path.name)
        return data


def install(source, output):
    source = source.resolve(strict=True)
    # Resolve the parent, not the final component. An existing output, including
    # a symlink or prior partial install, belongs to its owner and is preserved.
    output = output.parent.resolve(strict=True) / output.name
    if output == source or source in output.parents or output in source.parents:
        raise ValueError("Separate source and output directories are required")
    modules = {name: read_module(source / name) for name in V3}
    modules.update({name: read_module(HERE / name) for name in STANDBY})
    digests = {name: hashlib.sha256(data).hexdigest() for name, data in modules.items()}
    if any(digests[name] != expected for name, expected in V3.items()):
        raise ValueError("The source is not the measured V3 runtime")
    for name, data in modules.items():
        compile(data, name, "exec")
    output.mkdir(mode=0o700)
    if stat.S_IMODE(output.stat().st_mode) != 0o700:
        raise ValueError("Runtime output requires mode 0700")
    installed = {}
    for name, data in modules.items():
        # The callable standby entry point is installed last. Nothing from the
        # source is executed to produce this receipt.
        fd = os.open(output / name, os.O_WRONLY | os.O_CREAT | os.O_EXCL | os.O_NOFOLLOW, 0o600)
        with os.fdopen(fd, "wb") as stream:
            stream.write(data)
        installed[name] = hashlib.sha256(read_module(output / name)).hexdigest()
        if installed[name] != digests[name]:
            raise ValueError("Installed bytes differ: " + name)
    return {"sourceSha256": digests, "installedSha256": installed}


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--source", type=Path, required=True)
    parser.add_argument("--out", type=Path, required=True)
    args = parser.parse_args()
    print(json.dumps(install(args.source, args.out), sort_keys=True))
