"""Host admission races and memory gates. No guest process is started."""
from concurrent.futures import ThreadPoolExecutor
from functools import partial
import os
import sys
import threading
import unittest
from unittest.mock import patch
import uuid

import test_broker as fixtures


@unittest.skipUnless(sys.platform == 'linux','Linux KVM broker')
class SlotTests(unittest.TestCase):
    def setUp(self):
        import broker
        import slots_broker
        self.slots = slots_broker
        memory = patch.object(slots_broker,'available_memory',return_value=16*1024**3)
        self.memory = memory.start()
        self.addCleanup(memory.stop)
        affinity = patch.object(slots_broker.os,'sched_getaffinity',return_value=set(range(4)))
        affinity.start()
        self.addCleanup(affinity.stop)
        with patch.object(broker,'Broker',partial(slots_broker.SlotBroker,slots=4)):
            fixtures.LinuxBrokerTests.setUp(self)
        self.addCleanup(fixtures.LinuxBrokerTests.tearDown,self)

    def request(self):
        return dict(fixtures.LinuxBrokerTests.prepare_request(self),
                    executionId=str(uuid.uuid4()),creationId=str(uuid.uuid4()))

    def test_five_racing_reservations_exactly_four_boot_ids_and_reuse_only_after_retirement(self):
        gate = threading.Barrier(5)
        requests = [self.request() for _ in range(5)]
        def reserve(value):
            gate.wait()
            try:
                return self.broker.dispatch('/prepare',value)
            except self.slots.Rejected as error:
                self.assertEqual(str(error),'BROKER_BUSY_OR_UNCERTAIN')
        with ThreadPoolExecutor(max_workers=5) as pool:
            results = list(pool.map(reserve,requests))
        accepted = [(req,reply) for req,reply in zip(requests,results) if reply]
        self.assertEqual(len({a[1]['resourceId'] for a in accepted}),4)
        self.assertEqual(len(self.broker.records),4)
        self.assertEqual(self.broker.capacity(),'BUSY')
        req,reply=accepted[0]
        self.assertEqual(self.broker.dispatch('/prepare',req),reply)
        self.broker.dispatch('/cleanup',fixtures.LinuxBrokerTests.cleanup_request(self,req,reply['resourceId']))
        self.assertEqual(self.broker.capacity(),'READY')
        self.broker.dispatch('/prepare',requests[results.index(None)])
        self.assertEqual(self.broker.capacity(),'BUSY')
        self.assertEqual(self.broker.dispatch('/snapshot',{})['totals']['qemuStarted'],0)

    def test_single_uncertain_row_blocks_remaining_capacity(self):
        req=self.request()
        self.broker.dispatch('/prepare',req)
        row=self.broker.records[req['executionId']]
        row['prepared']['normalDeadlineMs']=0
        self.assertEqual(self.broker.capacity(),'UNCERTAIN')
        with self.assertRaisesRegex(self.slots.Rejected,'BROKER_BUSY_OR_UNCERTAIN'):
            self.broker.dispatch('/prepare',self.request())
        row['state']='STARTING'
        with patch.object(self.broker,'guardian_absent',return_value=True):
            self.assertEqual(self.broker.capacity(),'UNCERTAIN')
        row['state']='CLOSED'
        self.assertEqual(self.broker.capacity(),'UNCERTAIN')

    def test_host_memory_accounts_for_all_guests_host_margin_and_pinned_kit(self):
        expected=4*self.slots.GUEST_BYTES+self.slots.HOST_RESERVE_BYTES+3*8192
        self.memory.return_value=expected-1
        with self.assertRaisesRegex(self.slots.Rejected,'HOST_MEMORY_INSUFFICIENT'):
            self.slots.check_host(4,self.kit,self.expected)
        self.memory.return_value=expected
        self.slots.check_host(4,self.kit,self.expected)
        self.memory.return_value=self.slots.GUEST_BYTES+self.slots.HOST_RESERVE_BYTES-1
        self.assertEqual(self.broker.capacity(),'BUSY')
        for slots in (0,5,True):
            with self.assertRaisesRegex(self.slots.Rejected,'HOST_SLOTS_REJECTED'):
                self.slots.check_host(slots,self.kit,self.expected)

    def test_restart_recounts_unmaterialized_reservations_under_memory_pressure(self):
        requests=[self.request() for _ in range(4)]
        self.broker.dispatch('/prepare',requests[0])
        self.broker.dispatch('/prepare',requests[1])
        self.broker.dispatch('/prepare',requests[2])
        self.broker.kit.close()
        os.close(self.broker.lock_fd)
        self.broker=self.slots.SlotBroker(self.kit,self.expected,self.state,self.scratch,self.broker.context['hostId'],4)
        self.memory.return_value=4*self.slots.GUEST_BYTES+self.slots.HOST_RESERVE_BYTES-1
        self.assertEqual(self.broker.capacity(),'BUSY')
        last=self.request()
        with self.assertRaisesRegex(self.slots.Rejected,'BROKER_BUSY_OR_UNCERTAIN'):
            self.broker.dispatch('/prepare',last)
        self.assertEqual(len(self.broker.records),3)
        first=requests[0]
        self.broker.dispatch('/cleanup',fixtures.LinuxBrokerTests.cleanup_request(self,first))
        self.assertEqual(self.broker.capacity(),'READY')
        self.broker.dispatch('/prepare',last)
        self.assertEqual(self.broker.capacity(),'BUSY')
