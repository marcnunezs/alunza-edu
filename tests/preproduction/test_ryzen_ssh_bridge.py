"""Exercise the Linux socket bridge without contacting an SSH server or creating a VM."""

import asyncio
import importlib.util
import os
import signal
import socket
import stat
import sys
import tempfile
import time
import unittest
from pathlib import Path
from unittest.mock import patch


source = Path(__file__).resolve().parents[2] / "infra/preproduction/ryzen-ssh-bridge.py"
spec = importlib.util.spec_from_file_location("ryzen_bridge", source)
bridge = importlib.util.module_from_spec(spec)
spec.loader.exec_module(bridge)


def request(data):
    reader = asyncio.StreamReader()
    reader.feed_data(data)
    reader.feed_eof()
    return reader


class BridgeTest(unittest.IsolatedAsyncioTestCase):
    async def test_forwards_one_fixed_request_and_strips_extra_headers(self):
        child = """
import sys
raw = sys.stdin.buffer.read()
assert b'Authorization' not in raw
assert raw.startswith(b'POST /inspect HTTP/1.1\\r\\n')
assert raw.endswith(b'\\r\\n\\r\\n{}')
sys.stdout.buffer.write(b'HTTP/1.1 200 OK\\r\\nContent-Length: 4\\r\\n\\r\\ntrue')
"""
        reader = request(b"POST /inspect HTTP/1.1\r\nAuthorization: unused\r\nContent-Length: 2\r\n\r\n{}")
        result = await bridge.forward(reader, [sys.executable, "-c", child])
        self.assertTrue(result.endswith(b"\r\n\r\ntrue"))

    async def test_rejects_invalid_frames_before_opening_ssh(self):
        for frame in (
            b"POST /snapshot HTTP/1.1\r\nContent-Length: 2\r\n\r\n{}",
            b"POST /inspect HTTP/1.1\r\nContent-Length: 2\r\nContent-Length: 2\r\n\r\n{}",
            b"POST /inspect HTTP/1.1\r\nContent-Length: 2\r\nTransfer-Encoding: chunked\r\n\r\n{}",
            b"POST /inspect HTTP/1.1\r\nContent-Length: 2097153\r\n\r\n",
        ):
            with self.subTest(frame=frame), self.assertRaises(ValueError):
                await bridge.forward(request(frame), ["/missing/ssh"])

    async def test_incomplete_or_untrusted_response_fails_closed(self):
        for reply in (b"HTTP/1.1 200 OK\r\nContent-Length: 2\r\n\r\n{",
                      b"HTTP/1.1 200 OK\r\nContent-Length: 2\r\n\r\n{}extra",
                      b"HTTP/1.1 401 Unauthorized\r\nContent-Length: 2\r\n\r\n{}"):
            child = "import sys;sys.stdin.buffer.read();sys.stdout.buffer.write(" + repr(reply) + ")"
            with self.subTest(reply=reply), self.assertRaises((ValueError, EOFError)):
                await bridge.forward(request(b"POST /status HTTP/1.0\r\nContent-Length: 2\r\n\r\n{}"),
                                     [sys.executable, "-c", child])

    async def test_refuses_existing_socket_without_removing_it(self):
        with tempfile.TemporaryDirectory() as directory, socket.socket(socket.AF_UNIX) as original:
            path = Path(directory) / "broker.sock"
            original.bind(str(path))
            original.listen()
            old = path.stat()
            with self.assertRaises(OSError):
                await bridge.serve(path, [])
            self.assertEqual(path.stat().st_ino, old.st_ino)
            self.assertTrue(stat.S_ISSOCK(path.stat().st_mode))

    async def test_real_socket_end_to_end_and_shutdown(self):
        with tempfile.TemporaryDirectory() as directory:
            path = Path(directory) / "broker.sock"
            remote = ("import sys; sys.stdin.buffer.read(); "
                      "sys.stdout.buffer.write(b'HTTP/1.0 200 OK\\r\\nContent-Length: 2\\r\\n\\r\\n{}')")
            child = ("import asyncio,runpy,sys; b=runpy.run_path(sys.argv[1]); "
                     "asyncio.run(b['serve'](b['Path'](sys.argv[2]), [sys.executable, '-c', sys.argv[3]]))")
            process = await asyncio.create_subprocess_exec(sys.executable, "-c", child, str(source), str(path), remote)
            try:
                for _ in range(100):
                    if path.exists():
                        break
                    await asyncio.sleep(0.02)
                self.assertEqual(stat.S_IMODE(path.stat().st_mode), 0o600)
                reader, writer = await asyncio.open_unix_connection(str(path))
                try:
                    writer.write(b"POST /inspect HTTP/1.1\r\nContent-Length: 2\r\n\r\n{}")
                    await writer.drain()
                    status, response = await asyncio.wait_for(bridge.read_frame(reader, 10), 2)
                    self.assertEqual((status, response), (b"HTTP/1.0 200 OK", b"{}"))
                finally:
                    writer.close()
                    await writer.wait_closed()
                process.send_signal(signal.SIGTERM)
                self.assertEqual(await asyncio.wait_for(process.wait(), 3), 0)
                self.assertFalse(path.exists())
            finally:
                if process.returncode is None:
                    process.kill()
                    await process.wait()

    def test_pins_host_and_identity_and_refuses_readable_key(self):
        with tempfile.TemporaryDirectory() as d:
            identity, hosts = (Path(d, name) for name in ("id", "known_hosts"))
            for f in (identity, hosts):
                f.touch(mode=0o600)
            cmd = bridge.ssh_command(identity, hosts, "service@192.0.2.1", 22)
            for option in ("StrictHostKeyChecking=yes", "IdentityAgent=none", "IdentitiesOnly=yes",
                           "GlobalKnownHostsFile=/dev/null", "ClearAllForwardings=yes", "BatchMode=yes"):
                self.assertIn(option, cmd)
            self.assertEqual(cmd[-2:], ["service@192.0.2.1", "alunza-broker-v1"])
            os.chmod(identity, 0o644)
            with self.assertRaises(ValueError):
                bridge.ssh_command(identity, hosts, "service@192.0.2.1", 22)

    def test_rejects_mutable_parent_of_pinned_host_file(self):
        with tempfile.TemporaryDirectory() as d:
            private = Path(d) / "keys"
            private.mkdir(mode=0o700)
            identity, hosts = private / "id", private / "known_hosts"
            identity.touch(mode=0o600)
            hosts.touch(mode=0o600)
            os.chmod(d, 0o777)
            with self.assertRaisesRegex(ValueError, "untrusted ancestor"):
                bridge.ssh_command(identity, hosts, "service@192.0.2.1", 22)
            os.chmod(d, 0o700)

    def test_multiplex_only_reuses_its_own_connection(self):
        with tempfile.TemporaryDirectory() as d:
            identity, hosts, control = (Path(d, name) for name in ("id", "known_hosts", "s"))
            for file in (identity, hosts):
                file.touch(mode=0o600)
            command = bridge.ssh_command(identity, hosts, "service@192.0.2.1", 22)
            master, channel = bridge.multiplex_commands(command, control)
            for cmd in (master, channel):
                self.assertIn("StrictHostKeyChecking=yes", cmd)
                self.assertIn("ClearAllForwardings=yes", cmd)
                self.assertEqual(cmd[cmd.index("-S")+1], str(control))
            self.assertIn("ControlPersist=no", master)
            self.assertIn("--pdeathsig", master)
            self.assertIn("ProxyCommand=/bin/false", channel)
            self.assertEqual(channel[-1], "alunza-broker-v1")

    async def test_no_listener_or_control_directory_if_authentication_fails(self):
        with tempfile.TemporaryDirectory() as d:
            path = Path(d) / "broker.sock"
            with patch.object(bridge, "multiplex_commands", return_value=(["/bin/false"], [])):
                with self.assertRaises(ConnectionError):
                    await bridge.multiplexed_bridge(path, [])
            self.assertEqual(list(Path(d).iterdir()), [])

    async def test_four_channels_correlate_replies_and_enforce_live_lease(self):
        relay = source.parents[1] / "runner/linux-vm/ssh-relay.py"
        with tempfile.TemporaryDirectory() as directory:
            base = Path(directory)
            endpoint, lease = base / "broker.sock", base / "channel.lease"
            lease.touch(mode=0o600)
            received = []
            async def broker(reader, writer):
                _, body = await bridge.read_frame(reader, 256)
                received.append(body)
                await asyncio.sleep(0.01)
                writer.write(b"HTTP/1.0 200 OK\r\nContent-Length: " + str(len(body)).encode()
                             + b"\r\n\r\n" + body)
                await writer.drain()
                writer.close()
                await writer.wait_closed()
            script = ("import os,runpy,sys;os.environ['SSH_ORIGINAL_COMMAND']=sys.argv.pop();"
                      "sys.argv.pop(0);runpy.run_path(sys.argv[0],run_name='__main__')")
            cmd = [sys.executable, "-c", script, str(relay), "--socket", str(endpoint),
                   "--ledger", str(base / "ssh-starts.db"), "--maximum", "10",
                   "--expires", str(int(time.time())+120), "--lease-file", str(lease),
                   "--persistent", "alunza-broker-v1"]
            server = await asyncio.start_unix_server(broker, path=endpoint)
            endpoint.chmod(0o600)
            async with server:
                pool = bridge.ChannelPool(cmd, 4)
                try:
                    await pool.start()
                    for wave in range(2):
                        bodies = [f'{{"id":{wave * 4 + i}}}'.encode() for i in range(4)]
                        responses = await asyncio.gather(*(pool.exchange(
                            b"POST /status HTTP/1.1\r\nContent-Type: application/json\r\nContent-Length: "
                            + str(len(body)).encode() + b"\r\n\r\n" + body) for body in bodies))
                        self.assertEqual([r.split(b"\r\n\r\n")[1] for r in responses], bodies)
                    lease.unlink()
                    denied = await asyncio.gather(*(pool.exchange(
                        b"POST /status HTTP/1.1\r\nContent-Type: application/json\r\n"
                        b"Content-Length: 2\r\n\r\n{}") for _ in range(4)), return_exceptions=True)
                    self.assertTrue(all(isinstance(error, ValueError) for error in denied))
                    self.assertEqual(len(received), 8)
                finally:
                    await pool.close()

    async def test_mismatched_response_id_discards_channel_without_replay(self):
        child = ("import sys;out=sys.stdout.buffer;out.write(b'ALUNZA-STREAM/1\\n');out.flush();"
                 "sys.stdin.buffer.readline();out.write(b'0'*32+b'\\n');out.flush()")
        pool = bridge.ChannelPool([sys.executable, "-c", child, "ignored"], 1)
        await pool.start()
        try:
            with self.assertRaisesRegex(ValueError, "correlation mismatch"):
                await pool.exchange(b"request")
            self.assertIsNone(pool.idle.get_nowait())
        finally:
            await pool.close()


if __name__ == "__main__":
    unittest.main()
