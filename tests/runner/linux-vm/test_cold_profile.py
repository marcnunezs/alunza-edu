"""The opt-in cold guest derives only from the measured transport and preserves the gates."""
import hashlib
import importlib.util
import io
import os
from pathlib import Path
import sys
import tarfile
import tempfile
import unittest


SOURCE=Path(__file__).resolve().parents[3]/'infra/runner/linux-vm'
PROFILE=SOURCE/'cold-profile'
spec=importlib.util.spec_from_file_location('alunza_cold_prepare',PROFILE/'prepare.py')
prepare=importlib.util.module_from_spec(spec)
spec.loader.exec_module(prepare)
spec=importlib.util.spec_from_file_location('alunza_sealed_bundle',PROFILE/'sealed_bundle.py')
sealed_bundle=importlib.util.module_from_spec(spec)
spec.loader.exec_module(sealed_bundle)


class ColdProfileTests(unittest.TestCase):
    def test_physical_core_runtime_requires_known_guardian_and_keeps_all_qmp_gates(self):
        spec=importlib.util.spec_from_file_location('alunza_pinned_cores',PROFILE/'pin_runtime.py')
        pin=importlib.util.module_from_spec(spec)
        spec.loader.exec_module(pin)
        raw=(SOURCE/'broker.py').read_bytes()
        with self.assertRaises(ValueError):
            pin.derive_guardian(raw+b'\n')
        code=pin.derive_guardian(raw).decode()
        self.assertEqual(hashlib.sha256(code.encode()).hexdigest(),'ba7ced8173c29f2a3a020e07cd369a5d8b5a579999233fe5b5b0caab4a239c5e')
        procedure=code[code.index('def confirm_qmp('):code.index('class Receipt:')]
        commands=('query-kvm','query-uuid','query-status',"bind_vcpu(command('query-cpus-fast')",'query-memory-size-summary',"command('cont')")
        self.assertEqual([procedure.index(x) for x in commands],sorted(procedure.index(x) for x in commands))
        with tempfile.TemporaryDirectory() as temp:
            v3=Path(temp)/'v3'
            prepare.install_runtime(v3,True)
            pin.install(v3,Path(temp)/'pinned')
            self.assertEqual((Path(temp)/'pinned/broker_base.py').read_text(),code)

    @unittest.skipUnless(sys.platform=='linux','Linux host topology and process identities')
    def test_physical_core_choices_skip_smt_siblings_and_reserve_two_host_cores(self):
        spec=importlib.util.spec_from_file_location('alunza_cpu_placement',PROFILE/'cpu_placement.py')
        placement=importlib.util.module_from_spec(spec)
        sys.path.insert(0,str(SOURCE))
        try:
            spec.loader.exec_module(placement)
        finally:
            sys.path.pop(0)
        with tempfile.TemporaryDirectory() as temp:
            topology=Path(temp)
            for cpu in range(12):
                info=topology/f'cpu{cpu}'/'topology'
                info.mkdir(parents=True)
                (info/'physical_package_id').write_text('0')
                (info/'core_id').write_text(str(cpu%6))
            self.assertEqual(placement.core_candidates(range(12),topology),[((0,core),core) for core in range(2,6)])
            with self.assertRaises(ValueError):
                placement.core_candidates(range(5),topology)
            pid=os.getpid()
            stat_fields=Path('/proc/self/stat').read_text().rsplit(')',1)[1].split()
            from json import dumps
            (topology/'run-one.placement.json').write_text(dumps({'packageId':0,'coreId':2,'bootId':'one','qemuPid':pid}))
            identity={'pid':pid,'ticks':int(stat_fields[19]),'bootId':Path('/proc/sys/kernel/random/boot_id').read_text().strip()}
            (topology/'run-one.qemu.json').write_text(dumps(identity))
            self.assertTrue(placement.previous_qemu_alive(topology,0,2))
            identity['ticks']-=1
            (topology/'run-one.qemu.json').write_text(dumps(identity))
            self.assertFalse(placement.previous_qemu_alive(topology,0,2))

    def test_virtio_runtime_uses_original_guardian_and_new_single_receipt_console(self):
        with tempfile.TemporaryDirectory() as temp:
            target=Path(temp)/'runtime'
            prepare.install_runtime(target,True)
            self.assertEqual(prepare.digest(target/'broker_base.py'),prepare.BASE_BROKER)
            self.assertEqual(prepare.digest(target/'firmware_broker.py'),prepare.digest(PROFILE/'firmware_broker.py'))
            self.assertEqual(prepare.digest(target/'broker.py'),prepare.digest(PROFILE/'virtio_broker.py'))
            self.assertFalse((target/'cpu_placement.py').exists())
            self.assertNotIn('cpu_placement',(target/'broker_base.py').read_text())
        guest=prepare.derive_guest((SOURCE/'guest.cjs').read_bytes(),True)
        self.assertEqual(hashlib.sha256(guest).hexdigest(),'318278701f56b60cdf5560741f703d314973c1a00b273b6803e8912089c0aaac')
        for gate in (b'admission.bundleManifestSha256',b'admission.bundleSha256',b'verifyExtractedBundle(manifest, bundleRoot)',
                     b'validateRequest(',b'verifyEnvelope(envelope)',b'runner.inspectDockerRunner(',b'await runner.execute('):
            self.assertIn(gate,guest)
        self.assertNotIn(b'fs.mkdirSync(bundleRoot',guest)

    def test_sealed_tree_checks_archive_shape_link_type_and_digest_before_install(self):
        payload=b'one'
        inventory=[{'path':'lib/main.js','bytes':len(payload),'sha256':hashlib.sha256(payload).hexdigest()}]
        for case in ('valid','link','extra','changed','duplicate','unsafe-path','missing'):
            with self.subTest(case=case), tempfile.TemporaryDirectory() as temp:
                root=Path(temp)
                archive=root/'runner.tar.gz'
                rows=[dict(inventory[0])]
                if case=='unsafe-path':
                    rows[0]['path']='../main.js'
                with tarfile.open(archive,'w:gz') as package:
                    if case!='missing':
                        entry=tarfile.TarInfo('other.js' if case=='extra' else rows[0]['path'])
                        if case=='link':
                            entry.type=tarfile.SYMTYPE
                            entry.linkname='main.js'
                            package.addfile(entry)
                        else:
                            entry.size=len(payload)
                            package.addfile(entry,io.BytesIO(b'two' if case=='changed' else payload))
                            if case=='duplicate':
                                package.addfile(entry,io.BytesIO(payload))
                if case=='valid':
                    dirs,files=sealed_bundle.archive_tree(archive,rows,root/'tree')
                    self.assertEqual(dirs,['lib'])
                    self.assertEqual(set(files),{'lib/main.js'})
                    self.assertEqual((root/'tree/lib/main.js').read_bytes(),payload)
                else:
                    with self.assertRaises(ValueError):
                        sealed_bundle.archive_tree(archive,rows,root/'tree')

    def test_runtime_install_retains_measured_broker_and_pinned_smbios_wrapper(self):
        with tempfile.TemporaryDirectory() as temp:
            target=Path(temp)/'runtime'
            prepare.install_runtime(target)
            self.assertEqual(prepare.digest(target/'broker_base.py'),prepare.BASE_BROKER)
            self.assertEqual(prepare.digest(target/'broker.py'),'c9a40e5ebb46f8fbf8c3d69b39a8998b0bad2ee36673cd07e870847a4f221b4e')
            with self.assertRaises(FileExistsError):
                prepare.install_runtime(target)

    def test_early_devtmpfs_checks_block_device_before_mount_and_keeps_engine_slice(self):
        original=(PROFILE/'alunza-single-docker.service').read_text()
        unit=prepare.early_engine_unit(original)
        self.assertEqual(hashlib.sha256(unit.encode()).hexdigest(),'4d63f572366a958def298b32169c6b2e79a17cbfea05c26cdb305b0bd541b85e')
        self.assertLess(unit.index('wait-store.sh'),unit.index('/usr/bin/mount'))
        self.assertIn('Slice=alunzasingleexecutor.slice',unit)
        self.assertIn('[ -b /dev/nvme0n1 ]',(PROFILE/'wait-store.sh').read_text())
        self.assertIn('After=alunza-single-docker.service',prepare.early_guest_unit('After=basic.target'))
        with self.assertRaises(ValueError):
            prepare.early_guest_unit('After=another.target')

    def test_frozen_guest_and_fresh_engine_remain_bound_to_each_execution(self):
        original=(SOURCE/'guest.cjs').read_bytes()
        with self.assertRaises(ValueError):
            prepare.derive_guest(original+b'\n')
        guest=prepare.derive_guest(original)
        self.assertEqual(hashlib.sha256(guest).hexdigest(),
                         '98172d76f5b2cb81e75f8c32287edad0b1913502d27db236bcd4a2e5781677f8')
        for gate in (b'validateRequest(',b'admission.bootId',b'flag: \'wx\'',b'verifyExtractedBundle(',
                     b'verifyEnvelope(envelope)',b'runner.inspectDockerRunner(',b'await runner.execute(',
                     b"event: 'clean', containers: 0",b"'/containers/json?all=1', remaining(true)"):
            self.assertIn(gate,guest)
        self.assertNotIn(b"cli('systemd-run'",guest)

    def test_early_engine_unit_has_same_delegated_boundary_and_private_store(self):
        unit=(PROFILE/'alunza-single-docker.service').read_text()
        for item in ('Requires=dev-nvme0n1.device alunzasingleexecutor.slice',
                     'Slice=alunzasingleexecutor.slice','Delegate=yes','KillMode=control-group',
                     'nosuid,nodev /dev/nvme0n1','--host=unix:///run/alunza-docker.sock',
                     '--bridge=none','--iptables=false','--ip-forward=false','--ip-masq=false',
                     '--exec-opt=native.cgroupdriver=systemd','--add-runtime=alunza-crun=/usr/local/bin/crun'):
            self.assertIn(item,unit)
        self.assertNotIn('tcp://',unit)
