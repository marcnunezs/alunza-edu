"""Exercise real durable reservations and retirement with inert processes and pipes."""
from concurrent.futures import ThreadPoolExecutor
import hashlib
import importlib
import importlib.util
import json
import os
from pathlib import Path
import shutil
import subprocess
import sys
import tempfile
import threading
import time
from types import SimpleNamespace
import unittest
from unittest.mock import patch
import uuid


SOURCE = Path(__file__).resolve().parents[3] / 'infra/runner/linux-vm'


@unittest.skipUnless(sys.platform == 'linux','Linux process identities, UDS and memfd required')
class StandbyTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.runtime = tempfile.TemporaryDirectory()
        target = Path(cls.runtime.name) / 'deployed'
        spec = importlib.util.spec_from_file_location('prepare_cold_test',SOURCE/'cold-profile/prepare.py')
        prepare = importlib.util.module_from_spec(spec)
        spec.loader.exec_module(prepare)
        prepare.install_runtime(target,True)
        for name in ('standby_guardian.py','standby_host.py','bounded_host.py'):
            shutil.copyfile(SOURCE/'standby'/name,target/name)
        cls.module_names = ('broker','broker_base','slots_broker','protocol','firmware_broker','standby_guardian','standby_host','bounded_host')
        cls.previous = {name:sys.modules.pop(name) for name in cls.module_names if name in sys.modules}
        sys.path.insert(0,str(target))
        cls.host = importlib.import_module('standby_host')
        cls.guardian = importlib.import_module('standby_guardian')
        cls.protocol = importlib.import_module('protocol')
        sys.path.pop(0)

    @classmethod
    def tearDownClass(cls):
        for name in cls.module_names:
            sys.modules.pop(name,None)
        sys.modules.update(cls.previous)
        cls.runtime.cleanup()

    def setUp(self):
        self.temp = tempfile.TemporaryDirectory()
        root = Path(self.temp.name)
        self.kit,self.state,self.scratch = [root/folder for folder in ('kit','state','scratch')]
        for path in (self.kit,self.state,self.scratch):
            path.mkdir(mode=0o700)
        raw = b'fixture'
        digest = hashlib.sha256(raw).hexdigest()
        self.manifest = {'schemaVersion':1, 'scope':'LOCAL_VM_API','runnerVersion':'imp-03-quickjs.13',
                       'virginBase':'supplied-declaration-not-forensic-proof','coldProfile':'standby-single-use-virtio-v1',
                       'guestEntrypointSha256':digest,'capsuleImageId':'sha256:'+digest,
                       'sourceDigest':digest,'bundleSha256':digest,'bundleManifestSha256':digest,'runtime':{},
                       'files':{name:{'bytes':len(raw),'sha256':digest} for name in self.protocol.ARTIFACTS}}
        for name in self.protocol.ARTIFACTS:
            (self.kit/name).write_bytes(raw)
        file=self.kit/'guest-manifest.json'
        self.protocol.durable_json(file,self.manifest)
        self.expected=hashlib.sha256(file.read_bytes()).hexdigest()
        self.check=patch.object(self.host,'check_host')
        self.check.start()
        self.mem=patch.object(self.host,'available_memory',return_value=20*1024**3)
        self.mem.start()
        self.host_id=str(uuid.uuid4())
        self.broker = self.new_broker()
        self.campaign=str(uuid.uuid4())
        self.children=[]

    def new_broker(self):
        return self.host.StandbyBroker(self.kit,self.expected,self.state,self.scratch,self.host_id,4,20,int(time.time()+600))

    def tearDown(self):
        for child in self.children:
            if child.poll() is None:
                child.terminate()
            child.wait()
        self.release_broker()
        self.mem.stop()
        self.check.stop()
        self.temp.cleanup()

    def release_broker(self):
        self.broker.kit.close()
        os.close(self.broker.lock_fd)
        os.close(self.broker.parent_fd)

    def prime(self):
        # Only the external guest process is replaced. The reservation,
        # locks, readiness projection and execution inventory use real files.
        children=[subprocess.Popen([sys.executable,'-c','import time;time.sleep(90)']) for _ in range(4)]
        self.children.extend(children)
        with patch.object(self.host.subprocess,'Popen',side_effect=children):
            out=self.broker.dispatch('/pool/prime',{'campaignId':self.campaign,'wave':1})
        for boot in out['bootIds']:
            self.protocol.durable_json(self.broker.artifact(boot,'ready'),
                {'bootId':boot,'noAdmission':True,'readyEpochMs':self.host.now_ms()})
            (self.scratch/('execution-'+boot)).mkdir(mode=0o700)
        return out['bootIds']

    def prepared(self):
        eid=str(uuid.uuid4())
        raw=json.dumps({'executionId':eid,'requestId':'inert','exerciseVersionId':'fixed','testsVersion':'v1',
               'mode':'SUBMIT','entrypoint':'solve','code':'module.exports.solve=(a,b)=>a+b;',
               'tests':[{'id':'sum','visibility':'visible','args':[1,2],'expected':3}]})
        now=self.host.now_ms()
        return {'executionId':eid,'creationId':str(uuid.uuid4()),'context':self.broker.context,
                'inputSha256':hashlib.sha256(raw.encode()).hexdigest(),'normalDeadlineMs':now+29000,
                'cleanupDeadlineMs':now+39000},raw

    def test_concurrent_claims_are_durable_unique_and_receive_nothing_before_start(self):
        boots=self.prime()
        requests=[self.prepared()[0] for _ in range(5)]
        def reserve(req):
            try:
                return self.broker.dispatch('/prepare',req)['resourceId']
            except self.protocol.Rejected:
                return None
        with ThreadPoolExecutor(5) as pool:
            answers=list(pool.map(reserve,requests))
        self.assertEqual(set(answers),set(boots)|{None})
        self.assertEqual(self.broker.dispatch('/inspect',{})['capacity'],'BUSY')
        self.assertFalse(list(self.scratch.glob('*/request.json')))
        pos=next(i for i,b in enumerate(answers) if b)
        self.assertEqual(reserve(requests[pos]),answers[pos])
        self.assertEqual(len(list(self.state.glob('record-*.json'))),4)
        with self.assertRaises(self.protocol.Rejected):
            self.broker.dispatch('/pool/prime',{'campaignId':self.campaign,'wave':2})

    def test_start_persists_authority_before_single_handoff_and_verifies_input(self):
        self.prime()
        req,raw=self.prepared()
        boot=self.broker.dispatch('/prepare',req)['resourceId']
        res=self.broker.records[req['executionId']]['resource']
        with self.assertRaises(self.protocol.Rejected):
            self.broker.dispatch('/start',{**res,'inputJson':raw+' '})
        request=self.scratch/('execution-'+boot)/'request.json'
        self.assertFalse(request.exists())
        errors=[]
        def start():
            try:self.broker.dispatch('/start',{**res,'inputJson':raw})
            except self.protocol.Rejected as err:errors.append(str(err))
        sender=threading.Thread(target=start)
        sender.start()
        try:
            deadline=time.monotonic()+3
            while not request.exists() and time.monotonic()<deadline:time.sleep(.01)
            self.assertTrue(request.exists())
            original=request.read_bytes()
            admission=self.protocol.parse_json(original)
            desc=self.broker.births[boot]
            resolved,_,_=self.guardian.validate_handoff(admission,desc['virgin'],self.state,desc['bornMonotonic']+60)
            self.assertEqual(resolved,res)
            with self.assertRaises(self.protocol.Rejected):
                self.guardian.validate_handoff({**admission,'bootId':str(uuid.uuid4())},desc['virgin'],self.state,desc['bornMonotonic']+60)
            with self.assertRaises(self.protocol.Rejected):
                self.broker.dispatch('/start',{**res,'inputJson':raw})
            self.assertEqual(request.read_bytes(),original)
        finally:
            self.broker.children[boot].terminate()
            self.broker.children[boot].wait()
            sender.join(3)
        self.assertTrue(errors)
        self.assertEqual(self.broker.capacity(),'UNCERTAIN')
        proof=self.broker.cleanup(res)
        self.assertEqual(proof['proof']['kind'],'RETIRED')
        self.assertFalse(request.parent.exists())
        self.assertEqual(self.broker.cleanup(res)['proof']['resourceId'],boot)

    def test_expiring_virgins_and_uncertain_restart_never_gain_a_second_life(self):
        boots=self.prime()
        for boot in boots:
            self.broker.births[boot]['bornMonotonic']-=30
        self.assertEqual(self.broker.capacity(),'BUSY')
        with self.assertRaises(self.protocol.Rejected):
            self.broker.dispatch('/prepare',self.prepared()[0])
        for child in self.children:
            child.terminate()
            child.wait()
        self.release_broker()
        self.broker=self.new_broker()
        self.assertEqual(self.broker.capacity(),'UNCERTAIN')
        self.assertEqual(self.broker.drain()['retired'],4)
        self.assertEqual(self.broker.capacity(),'BUSY')
        self.assertTrue(all(self.broker.retirement(b)['clean'] for b in boots))
        self.assertFalse(list(self.scratch.iterdir()))

    def test_readiness_pipe_requires_exact_empty_admission_attestation(self):
        boot=str(uuid.uuid4())
        expected={'bootId':boot,'kitManifestSha256':'a'*64,'guestSha256':'b'*64,'event':'ready'}
        for body,valid in ((expected,True),({**expected,'bootId':str(uuid.uuid4())},False),({**expected,'input':'unbound'},False)):
            with self.subTest(valid=valid):
                left,right=os.pipe()
                os.write(right,self.guardian.VIRGIN_PREFIX+self.protocol.encoded(body)+b'\n')
                os.close(right)
                with os.fdopen(left,'rb') as stream:
                    if valid:
                        self.guardian.wait_virgin(SimpleNamespace(stdout=stream),expected,time.monotonic()+1)
                    else:
                        with self.assertRaises(self.protocol.Rejected):
                            self.guardian.wait_virgin(SimpleNamespace(stdout=stream),expected,time.monotonic()+1)

    def test_recovery_reaps_exact_recorded_process_even_after_scratch_is_gone(self):
        boot=self.prime()[0]
        req,_=self.prepared()
        self.broker.births[boot]['bornMonotonic']-=.1
        actual=self.broker.dispatch('/prepare',req)['resourceId']
        self.assertEqual(actual,boot)
        resource=self.broker.records[req['executionId']]['resource']
        child=self.broker.children[boot]
        child.terminate();child.wait()
        qemu=subprocess.Popen([sys.executable,'-c','import time;time.sleep(90)'])
        self.children.append(qemu)
        self.protocol.durable_json(self.broker.artifact(boot,'qemu'),self.guardian.identity(qemu.pid))
        work=Path(self.broker.paths(boot)['work'])
        work.rmdir()
        failed={'state':'CLOSED','response':{'resource':resource,'cleanupVerified':False,'result':None},
                'qemuStarted':True,'failure':'STANDBY_RETIREMENT_UNCONFIRMED'}
        self.protocol.durable_json(self.broker.artifact(boot,'result'),failed)
        proof=self.broker.cleanup(resource)
        self.assertEqual(proof['proof']['kind'],'RETIRED')
        self.assertEqual(qemu.wait(timeout=1),-9)
        self.assertTrue(self.broker.cleanup(resource)['cleanupVerified'])
        self.assertEqual(json.loads(self.broker.artifact(boot,'result').read_bytes()),failed)
