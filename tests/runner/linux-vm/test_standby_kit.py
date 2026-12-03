"""Exercise image mutation and byte readback with a disposable local ext4 image."""
import hashlib
import importlib.util
import json
import os
from pathlib import Path
import shutil
import subprocess
import tempfile
import unittest
from unittest.mock import patch


MODULE = Path(__file__).resolve().parents[3] / "infra/runner/linux-vm/standby/prepare.py"
spec = importlib.util.spec_from_file_location("standby_kit", MODULE)
kit = importlib.util.module_from_spec(spec)
spec.loader.exec_module(kit)
installer_spec = importlib.util.spec_from_file_location("standby_install", MODULE.with_name("install_runtime.py"))
installer = importlib.util.module_from_spec(installer_spec)
installer_spec.loader.exec_module(installer)


class StandbyKit(unittest.TestCase):
    def setUp(self):
        previous = os.umask(0o077)
        self.addCleanup(os.umask, previous)

    def test_rejects_an_unknown_parent_before_copying(self):
        with tempfile.TemporaryDirectory() as tmp:
            source = Path(tmp) / "source"
            source.mkdir()
            (source / "guest-manifest.json").write_bytes(b"{}")
            with self.assertRaises(ValueError):
                kit.prepare(source, Path(tmp) / "new-kit")
            self.assertFalse((Path(tmp) / "new-kit").exists())

    @unittest.skipUnless(os.name == "posix", "requires Linux ownership and file APIs")
    def test_runtime_install_verifies_measured_modules_and_rejects_stale_or_unrecognized_sources(self):
        with tempfile.TemporaryDirectory() as tmp:
            base = Path(tmp)
            source = base / "runtime-v3"
            source.mkdir()
            vm = MODULE.parents[1]
            source_files = {
                "broker_base.py": vm / "broker.py",
                "broker.py": vm / "cold-profile/virtio_broker.py",
                "firmware_broker.py": vm / "cold-profile/firmware_broker.py",
                "slots_broker.py": vm / "slots_broker.py",
                "protocol.py": vm / "protocol.py",
            }
            for name, file in source_files.items():
                shutil.copyfile(file, source / name)
            out = base / "new-runtime"
            command = [os.sys.executable, "-B", MODULE.with_name("install_runtime.py"), "--source", source, "--out", out]
            receipt = json.loads(subprocess.run(command, check=True, capture_output=True).stdout)
            self.assertEqual(receipt["sourceSha256"], receipt["installedSha256"])
            self.assertEqual(set(receipt["installedSha256"]), set(installer.V3) | set(installer.STANDBY))
            self.assertEqual(out.stat().st_mode & 0o777, 0o700)
            for name, sha in receipt["installedSha256"].items():
                self.assertEqual(sha, kit.digest(out / name))
                self.assertEqual((out / name).stat().st_mode & 0o777, 0o600)
            with self.assertRaises(FileExistsError):
                installer.install(source, out)
            (source / "broker_base.py").write_text("# modified source")
            wrong = base / "other-output"
            with self.assertRaises(ValueError):
                installer.install(source, wrong)
            self.assertFalse(wrong.exists())
            (source / "broker_base.py").unlink()
            (source / "broker_base.py").symlink_to(source_files["broker_base.py"])
            with self.assertRaises(OSError):
                installer.install(source, wrong)
            self.assertFalse(wrong.exists())

    @unittest.skipUnless(shutil.which("mkfs.ext4") and shutil.which("debugfs") and os.name == "posix",
                         "requires local ext4 tooling")
    def test_private_ext4_round_trip_preserves_the_parent_and_verifies_each_installed_byte(self):
        with tempfile.TemporaryDirectory() as tmp:
            base = Path(tmp)
            src, output = base / "source", base / "output"
            src.mkdir()
            tree = base / "fixture"
            guest = tree / "opt/alunza-single"
            guest.mkdir(parents=True)
            for name in ("guest.cjs", "protocol.cjs", "runner.tar.gz", "runner-bundle.json"):
                (guest / name).write_bytes(("unit " + name).encode())
            (src / "kernel").write_bytes(b"fixture kernel")
            (src / "docker-store.img").write_bytes(b"fixture store")
            with (src / "root.img").open("wb") as disk:
                disk.truncate(8 * 1024 * 1024)
            subprocess.run(["mkfs.ext4", "-Fq", "-d", tree, src / "root.img"],
                           check=True, capture_output=True)
            parent = {
                "coldProfile": "cold-virtio-sealed-runner-qboot-v3", "guestEntrypointSha256": kit.digest(guest / "guest.cjs"),
                "sourceDigest": "0" * 64, "runtime": {"runtime": "crun"}, "capsuleImageId": "sha256:" + "1" * 64,
                "bundleSha256": kit.digest(guest / "runner.tar.gz"), "bundleManifestSha256": kit.digest(guest / "runner-bundle.json"),
                "guestSupportFiles": {"/opt/alunza-single/protocol.cjs": kit.digest(guest / "protocol.cjs")},
                "files": {name: {"bytes": (src / name).stat().st_size, "sha256": kit.digest(src / name)} for name in kit.ARTIFACTS},
            }
            kit.write_json(src / "guest-manifest.json", parent)
            parent_hash = kit.digest(src / "guest-manifest.json")
            with patch.object(kit, "PARENT", parent_hash), patch.object(kit, "PARENT_GUEST", parent["guestEntrypointSha256"]):
                result = kit.prepare(src, output)
                with self.assertRaises(FileExistsError):
                    kit.prepare(src, output)
                with self.assertRaises(ValueError):
                    kit.prepare(src, src / "unwanted")
                self.assertFalse((src / "unwanted").exists())
            kit.verify_bases(src, parent)
            new = json.loads((output / "guest-manifest.json").read_bytes())
            self.assertEqual(result["kitManifestSha256"], kit.digest(output / "guest-manifest.json"))
            self.assertEqual(result["guestSha256"], kit.digest(MODULE.with_name("guest.cjs")))
            self.assertEqual(new["sourceKitManifestSha256"], parent_hash)
            self.assertNotEqual(new["files"]["root.img"]["sha256"], parent["files"]["root.img"]["sha256"])
            for name in ("kernel", "docker-store.img"):
                self.assertEqual(new["files"][name], parent["files"][name])
            for name in ("guest.cjs", "guest-v3.cjs", "standby-pins.json"):
                data = subprocess.run(["debugfs", "-R", "cat /opt/alunza-single/" + name, output / "root.img"],
                                      check=True, capture_output=True).stdout
                self.assertEqual(data, (output / "install" / ("verified-" + name)).read_bytes())
                if name != "guest.cjs":
                    self.assertEqual(hashlib.sha256(data).hexdigest(), new["guestSupportFiles"]["/opt/alunza-single/" + name])
            pins = json.loads((output / "install/standby-pins.json").read_bytes())
            self.assertEqual(set(pins), {"sourceDigest", "bundleManifestSha256", "bundleSha256", "capsuleImageId", "runtime"})


if __name__ == "__main__":
    unittest.main()
