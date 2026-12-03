"""Build a new private, single-use standby kit from the measured V3 disk set."""
import argparse
import hashlib
import json
import os
from pathlib import Path
import stat
import subprocess


PARENT = "9cf2a1bc3740a5ccdb3841f6e7781a6c1681f783224f73f73b898db5a7b16426"
PARENT_GUEST = "318278701f56b60cdf5560741f703d314973c1a00b273b6803e8912089c0aaac"
PROFILE = "standby-single-use-virtio-v1"
ARTIFACTS = ("kernel", "root.img", "docker-store.img")
HERE = Path(__file__).resolve().parent


def require(condition):
    if not condition:
        raise ValueError("Standby kit identity or readback mismatch")


def digest(path):
    with path.open("rb") as stream:
        return hashlib.file_digest(stream, "sha256").hexdigest()


def pinned_parent(source):
    require(digest(source / "guest-manifest.json") == PARENT)
    manifest = json.loads((source / "guest-manifest.json").read_bytes())
    require(manifest["coldProfile"] == "cold-virtio-sealed-runner-qboot-v3")
    require(manifest["guestEntrypointSha256"] == PARENT_GUEST)
    require(set(manifest["files"]) == set(ARTIFACTS))
    return manifest


def verify_bases(directory, parent):
    for name in ARTIFACTS:
        file = directory / name
        info = file.lstat()
        entry = parent["files"][name]
        require(stat.S_ISREG(info.st_mode) and info.st_nlink == 1)
        require(info.st_size == entry["bytes"] and digest(file) == entry["sha256"])


def write_json(path, value):
    path.write_bytes((json.dumps(value, indent=2, sort_keys=True) + "\n").encode())


def prepare(source, output):
    os.umask(0o077)
    source = source.resolve(strict=True)
    parent = pinned_parent(source)
    verify_bases(source, parent)
    output = output.resolve()
    require(source != output and source not in output.parents and output not in source.parents)
    output.mkdir(mode=0o700, exist_ok=False)
    staging = output / "install"
    staging.mkdir(mode=0o700)
    for name in ARTIFACTS:
        subprocess.run(["cp", "--reflink=auto", "--sparse=always", "--", source / name, output / name], check=True)
    verify_bases(output, parent)
    disk = output / "root.img"

    def debug(command, write=False):
        result = subprocess.run(["debugfs", *(["-w"] if write else []), "-R", command, disk],
                                cwd=staging, capture_output=True, check=True, timeout=60)
        return result.stdout

    guest_dir = "/opt/alunza-single/"
    debug("dump " + guest_dir + "guest.cjs guest-v3.cjs")
    require(digest(staging / "guest-v3.cjs") == PARENT_GUEST)
    # Bind the firmware's boot-only claims to immutable local copies.
    pins = {key: parent[key] for key in ("sourceDigest", "bundleManifestSha256", "bundleSha256", "capsuleImageId", "runtime")}
    write_json(staging / "standby-pins.json", pins)
    (staging / "guest.cjs").write_bytes((HERE / "guest.cjs").read_bytes())
    support = dict(parent["guestSupportFiles"])
    for path, sha in support.items():
        local = "parent-" + Path(path).name
        debug("dump " + path + " " + local)
        require(digest(staging / local) == sha)
    for name in ("runner.tar.gz", "runner-bundle.json"):
        debug("dump " + guest_dir + name + " " + name)
        key = "bundleSha256" if name.endswith(".gz") else "bundleManifestSha256"
        require(digest(staging / name) == parent[key])
    for name in ("guest.cjs", "guest-v3.cjs", "standby-pins.json"):
        path = guest_dir + name
        if name == "guest.cjs":
            debug("rm " + path, True)
        else:
            require(b"Inode:" not in debug("stat " + path))
        debug("write " + name + " " + path, True)
        local = staging / ("verified-" + name)
        debug("dump " + path + " " + local.name)
        sha = digest(staging / name)
        require(digest(local) == sha)
        if name != "guest.cjs":
            support[path] = sha
    verify_bases(source, parent)
    files = {name: {"bytes": (output / name).stat().st_size, "sha256": digest(output / name)} for name in ARTIFACTS}
    require(all(files[n] == parent["files"][n] for n in ("kernel", "docker-store.img")))
    require(files["root.img"]["sha256"] != parent["files"]["root.img"]["sha256"])
    # Existing receipt transport and the verified systemd cgroup units from V3
    # stay in the disk. The dedicated virtserialport is discovered in devtmpfs.
    manifest = {**parent, "coldProfile": PROFILE, "sourceKitManifestSha256": PARENT,
                "files": files, "guestSupportFiles": support, "guestEntrypointSha256": digest(staging / "guest.cjs")}
    write_json(output / "guest-manifest.json", manifest)
    return {"kitManifestSha256": digest(output / "guest-manifest.json"),
            "guestSha256": manifest["guestEntrypointSha256"], "image": manifest["capsuleImageId"]}


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--source", type=Path, required=True)
    parser.add_argument("--out", type=Path, required=True)
    args = parser.parse_args()
    print(json.dumps(prepare(args.source, args.out)))
