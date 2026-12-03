import concurrent.futures
import importlib.util
import io
import json
import os
from pathlib import Path
import socket
import tempfile
from threading import Thread
import time
from types import SimpleNamespace
import unittest
import uuid
from unittest.mock import patch


file = Path(__file__).resolve().parents[3] / 'infra/runner/linux-vm/ssh-relay.py'
spec = importlib.util.spec_from_file_location('alunza_ssh_relay', file)
relay = importlib.util.module_from_spec(spec)
spec.loader.exec_module(relay)


def frame(route='/inspect', extra=b'', body=b'{}'):
    return (b'POST ' + route.encode() + b' HTTP/1.1\r\nContent-Type: application/json\r\n' +
            b'Content-Length: ' + str(len(body)).encode() + b'\r\n' + extra + b'\r\n' + body)


class ForcedCommandTests(unittest.TestCase):
    def test_one_bounded_request_matches_the_existing_broker(self):
        self.assertEqual(relay.read_request(io.BytesIO(frame())), ('/inspect', b'{}'))
        for route in relay.ROUTES:
            self.assertEqual(relay.read_request(io.BytesIO(frame(route)))[0], route)

    def test_standby_inventory_and_preparation_are_operator_only(self):
        for route in ('/pool', '/pool/prime', '/pool/drain'):
            with self.subTest(route=route):
                self.assertNotIn(route, relay.ROUTES)
                with self.assertRaises(relay.Rejected):
                    relay.read_request(io.BytesIO(frame(route)))

    def test_snapshot_arbitrary_command_and_invalid_frames_are_rejected(self):
        for value in [frame('/snapshot'), frame('/execute'), frame(extra=b'Content-Length: 2\r\n'),
                      frame(extra=b'Transfer-Encoding: chunked\r\n'), frame()[:-1],
                      frame().replace(b'Length: 2', b'Length: 2097153'),
                      frame(extra=b'X-Large: '+b'a'*relay.MAX_HEADER+b'\r\n'),
                      frame().replace(b'POST', b'GET')]:
            with self.subTest(value=value[:70]), self.assertRaises(relay.Rejected):
                relay.read_request(io.BytesIO(value))
        with patch.dict('os.environ', {'SSH_ORIGINAL_COMMAND':'otro'}, clear=True):
            with self.assertRaisesRegex(relay.Rejected, 'COMMAND_REJECTED'):
                relay.handle(None, None)

    def test_window_reserves_existing_external_ttl_for_new_dispatch(self):
        relay.enforce_window('/prepare', 0, 61)
        relay.enforce_window('/status', 59.9, 60)
        for route in ('/prepare','/start'):
            with self.assertRaisesRegex(relay.Rejected, 'WINDOW_CLOSING'):
                relay.enforce_window(route, 0, 60)
        with self.assertRaisesRegex(relay.Rejected, 'WINDOW_CLOSED'):
            relay.enforce_window('/cleanup', 60, 60)

    def test_campaign_maximum_is_durable_and_atomic_across_entrants(self):
        with tempfile.TemporaryDirectory() as temp:
            path=Path(temp)/'ssh-starts.db'
            payloads=[json.dumps({'executionId':str(uuid.uuid4()),'creationId':str(uuid.uuid4())}).encode() for _ in range(8)]
            with self.assertRaisesRegex(relay.Rejected, 'CAMPAIGN_RESERVATION_REQUIRED'):
                relay.record_offer(path,'/start',payloads[0],2)
            def reserve(body):
                try:
                    relay.record_offer(path,'/prepare',body,2)
                    return True
                except relay.Rejected as error:
                    self.assertEqual(str(error),'CAMPAIGN_OFFER_LIMIT')
                    return False
            with concurrent.futures.ThreadPoolExecutor(max_workers=8) as pool:
                outcomes=list(pool.map(reserve,payloads))
            self.assertEqual(outcomes.count(True), 2)
            for body, approved in zip(payloads,outcomes):
                self.assertEqual(reserve(body),approved)
                if approved:
                    relay.record_offer(path,'/start',body,2)
                    relay.record_offer(path,'/start',body,2)
                    changed=json.loads(body)
                    changed['creationId']=str(uuid.uuid4())
                    with self.assertRaisesRegex(relay.Rejected, 'IDENTITY_REJECTED'):
                        relay.record_offer(path,'/start',json.dumps(changed),2)
            self.assertFalse(relay.admission_open(path,2,time.time()+65))

    def test_inspection_preserves_context_and_closes_admission_when_expiry_is_near(self):
        args=SimpleNamespace(socket=None,ledger=Path('unused'),expires=time.time()+59,maximum=1,lease_file=None)
        with patch.dict(os.environ, {'SSH_ORIGINAL_COMMAND':relay.COMMAND}, clear=True), \
             patch.object(relay,'check_socket'), patch.object(relay,'relay') as upstream:
            for initial,expected in [('READY','BUSY'),('UNCERTAIN','UNCERTAIN')]:
                response={'available':True,'context':{'id':'pinned'},'capacity':initial}
                upstream.return_value=(200,json.dumps(response).encode())
                status,data=relay.handle(args,io.BytesIO(frame()))
                self.assertEqual(status,200)
                self.assertEqual(json.loads(data),dict(response,capacity=expected))
            upstream.return_value=(200,b'{}')
            self.assertEqual(relay.handle(args,io.BytesIO(frame('/cleanup'))),(200,b'{}'))

    @unittest.skipUnless(hasattr(os, 'getuid') and hasattr(socket, 'AF_UNIX'), 'Unix peer metadata required')
    def test_handle_relays_json_only_to_the_pinned_private_socket(self):
        with tempfile.TemporaryDirectory() as temp, socket.socket(socket.AF_UNIX) as server:
            base=Path(temp).resolve()
            endpoint=base/'broker.sock'
            server.bind(str(endpoint))
            endpoint.chmod(0o600)
            server.listen(1)
            server.settimeout(3)
            requests=[]
            def serve():
                with server.accept()[0] as peer, peer.makefile('rb') as stream:
                    requests.append(relay.read_request(stream))
                    peer.sendall(b'HTTP/1.0 200 OK\r\nContent-Length: 2\r\n\r\n{}')
            thread=Thread(target=serve)
            thread.start()
            args=SimpleNamespace(socket=endpoint,ledger=base/'ssh-starts.db',expires=time.time()+65,maximum=1,lease_file=None)
            try:
                with patch.dict(os.environ, {'SSH_ORIGINAL_COMMAND':relay.COMMAND}, clear=True):
                    self.assertEqual(relay.handle(args, io.BytesIO(frame())), (200,b'{}'))
                    endpoint.chmod(0o660)
                    with self.assertRaisesRegex(relay.Rejected, 'SOCKET_REJECTED'):
                        relay.handle(args, io.BytesIO(frame()))
            finally:
                thread.join(4)
            self.assertEqual(requests,[('/inspect',b'{}')])
            self.assertFalse(args.ledger.exists())

    @unittest.skipUnless(hasattr(os, 'getuid'), 'Unix file ownership required')
    def test_forced_channel_rechecks_private_lease_after_request_arrives(self):
        with tempfile.TemporaryDirectory() as temp:
            base=Path(temp).resolve()
            lease=base/'channel.lease'
            lease.touch(mode=0o600)
            relay.check_lease(lease,base)
            lease.chmod(0o644)
            with self.assertRaisesRegex(relay.Rejected,'LEASE_REJECTED'):
                relay.check_lease(lease,base)
            lease.chmod(0o600)
            args=SimpleNamespace(socket=base/'broker.sock',ledger=base/'ssh-starts.db',
                                 expires=time.time()+70,maximum=1,lease_file=lease)
            def waiting_client(_):
                lease.unlink()
                return '/inspect',b'{}'
            with patch.dict(os.environ,{'SSH_ORIGINAL_COMMAND':relay.COMMAND}), patch.object(relay,'check_socket'), \
                    patch.object(relay,'read_request',side_effect=waiting_client), patch.object(relay,'relay') as upstream:
                with self.assertRaisesRegex(relay.Rejected,'LEASE_REVOKED'):
                    relay.handle(args,None)
                upstream.assert_not_called()
