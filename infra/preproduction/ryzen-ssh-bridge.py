"""Expose the restricted Ryzen broker to Nest on an owner-only Linux Unix socket."""

import argparse
import asyncio
import os
import re
import secrets
import signal
import socket
import stat
import tempfile
from pathlib import Path


REQUEST_LIMIT = 2 * 1024 * 1024
RESPONSE_LIMIT = 1024 * 1024
HEADER_LIMIT = 8192
ROUTES = {b"/inspect", b"/prepare", b"/start", b"/status", b"/cleanup"}
BUSY = b"HTTP/1.0 503 Service Unavailable\r\nContent-Length: 0\r\n\r\n"


def private_directory(path):
    if not path.is_absolute() or path.resolve(strict=True) != path:
        raise ValueError("real absolute directory required")
    info = path.lstat()
    if not stat.S_ISDIR(info.st_mode) or info.st_uid != os.getuid() or info.st_mode & 0o077:
        raise ValueError("private directory owned by the service required")
    for parent in path.parents:
        info = parent.lstat()
        # A root-owned sticky temporary directory protects entries owned by this UID.
        sticky_root = info.st_uid == 0 and info.st_mode & stat.S_ISVTX
        if info.st_uid not in (0, os.getuid()) or (info.st_mode & 0o022 and not sticky_root):
            raise ValueError("untrusted ancestor of service directory")


def ssh_command(identity, known_hosts, destination, port):
    if not re.fullmatch(r"[a-z_][a-z0-9_-]*@[a-zA-Z0-9][a-zA-Z0-9.-]*", destination):
        raise ValueError("invalid SSH destination")
    if not 1 <= port <= 65535:
        raise ValueError("invalid SSH port")
    for file in (identity, known_hosts):
        private_directory(file.parent)
        info = file.lstat()
        if (not stat.S_ISREG(info.st_mode) or info.st_uid != os.getuid()
                or info.st_mode & 0o077 or not re.fullmatch(r"/[a-zA-Z0-9._/-]+", str(file))):
            raise ValueError("private SSH file required")
    return [
        "/usr/bin/ssh", "-F", "/dev/null", "-T", "-a", "-x", "-i", str(identity),
        "-p", str(port), "-o", "BatchMode=yes", "-o", "IdentitiesOnly=yes",
        "-o", "IdentityAgent=none", "-o", "PreferredAuthentications=publickey",
        "-o", "HostKeyAlgorithms=ssh-ed25519", "-o", "StrictHostKeyChecking=yes",
        "-o", "GlobalKnownHostsFile=/dev/null", "-o", f"UserKnownHostsFile={known_hosts}",
        "-o", "UpdateHostKeys=no", "-o", "ClearAllForwardings=yes",
        "-o", "ConnectionAttempts=1", "-o", "ConnectTimeout=3", "--",
        destination, "alunza-broker-v1",
    ]


async def read_frame(reader, maximum):
    header = await reader.readuntil(b"\r\n\r\n")
    if len(header) > HEADER_LIMIT:
        raise ValueError("header too large")
    first, *lines = header[:-4].split(b"\r\n")
    lengths = []
    for line in lines:
        name, sep, value = line.partition(b":")
        if not sep or not re.fullmatch(rb"[A-Za-z0-9-]+", name):
            raise ValueError("invalid header")
        if name.lower() == b"transfer-encoding":
            raise ValueError("unsupported transfer encoding")
        if name.lower() == b"content-length":
            lengths.append(value.strip())
    if len(lengths) != 1 or not re.fullmatch(rb"[0-9]{1,8}", lengths[0]):
        raise ValueError("invalid length")
    size = int(lengths[0])
    if size > maximum:
        raise ValueError("frame too large")
    return first, await reader.readexactly(size)


async def request_frame(reader):
    first, body = await read_frame(reader, REQUEST_LIMIT)
    method, path, version = first.split(b" ")
    if method != b"POST" or path not in ROUTES or version not in (b"HTTP/1.0", b"HTTP/1.1"):
        raise ValueError("unsupported request")
    headers = (b" HTTP/1.1\r\nHost: localhost\r\nContent-Type: application/json\r\n"
               b"Connection: close\r\nContent-Length: ")
    return b"POST " + path + headers + str(len(body)).encode() + b"\r\n\r\n" + body


async def ssh_process(command):
    return await asyncio.create_subprocess_exec(
        *command, stdin=asyncio.subprocess.PIPE, stdout=asyncio.subprocess.PIPE,
        stderr=asyncio.subprocess.DEVNULL, limit=HEADER_LIMIT,
    )


async def discard(process):
    if process.returncode is None:
        try:
            process.kill()
        except ProcessLookupError:
            pass
    while await process.stdout.read(65536):
        pass
    await process.wait()


async def read_reply(reader):
    status, response = await read_frame(reader, RESPONSE_LIMIT)
    if not re.fullmatch(rb"HTTP/1\.[01] 200(?: [ -~]*)?", status):
        raise ValueError("broker request rejected")
    return (b"HTTP/1.0 200 OK\r\nContent-Type: application/json\r\nConnection: close\r\n"
            b"Content-Length: " + str(len(response)).encode() + b"\r\n\r\n" + response)


async def forward(reader, command, pool=None):
    frame = await request_frame(reader)
    if pool is not None and not pool.idle.empty():
        return await pool.exchange(frame)
    # A full pool must still allow a status or cleanup request through the master.
    process = await ssh_process(command)
    try:
        process.stdin.write(frame)
        await process.stdin.drain()
        process.stdin.close()
        reply = await read_reply(process.stdout)
        if await process.stdout.read(1) or await process.wait() != 0:
            raise ValueError("broker request rejected")
        return reply
    finally:
        if process.returncode is None:
            await discard(process)


class ChannelPool:
    """Lease one framed receiver to exactly one operation until its reply is consumed."""
    def __init__(self, command, count):
        self.command = [*command[:-1], "alunza-broker-stream-v1"]
        self.idle = asyncio.Queue(maxsize=count)
        self.count = count

    async def open_channel(self):
        process = await ssh_process(self.command)
        try:
            if await asyncio.wait_for(process.stdout.readline(), 4) != b"ALUNZA-STREAM/1\n":
                raise ConnectionError("restricted relay unavailable")
            return process
        except BaseException:
            await discard(process)
            raise

    async def start(self):
        for _ in range(self.count):
            self.idle.put_nowait(await self.open_channel())

    async def exchange(self, frame):
        process = self.idle.get_nowait()
        try:
            if process is None:
                process = await self.open_channel()
            tag = secrets.token_hex(16).encode() + b"\n"
            process.stdin.write(tag + frame)
            await process.stdin.drain()
            if await process.stdout.readexactly(len(tag)) != tag:
                raise ValueError("broker correlation mismatch")
            return await read_reply(process.stdout)
        except BaseException:
            # A lost reply is ambiguous. Only a subsequent operation may open a new channel.
            if process is not None:
                await discard(process)
            process = None
            raise
        finally:
            self.idle.put_nowait(process)

    async def close(self):
        while not self.idle.empty():
            process = self.idle.get_nowait()
            if process is not None:
                await discard(process)


async def serve(path, command, stop=None, pool=None):
    private_directory(path.parent)
    active = set()

    async def handle(reader, writer):
        task = asyncio.current_task()
        try:
            if len(active) >= 12:
                reply = BUSY
            else:
                active.add(task)
                try:
                    reply = await asyncio.wait_for(forward(reader, command, pool), 40)
                except (ValueError, OSError, EOFError, asyncio.LimitOverrunError, asyncio.TimeoutError):
                    reply = BUSY
            writer.write(reply)
            await asyncio.wait_for(writer.drain(), 2)
        except (OSError, asyncio.TimeoutError):
            pass
        finally:
            writer.close()
            active.discard(task)

    # Bind explicitly. start_unix_server(path=...) can unlink a live socket before binding.
    with socket.socket(socket.AF_UNIX, socket.SOCK_STREAM) as listener:
        listener.bind(str(path))
        inode = path.lstat().st_ino
        try:
            path.chmod(0o600)
            server = await asyncio.start_unix_server(handle, sock=listener, limit=HEADER_LIMIT)
            if stop is None:
                stop = stop_on_signal()
            async with server:
                await stop.wait()
            # Allow admitted calls (especially cleanup) to use their original deadline.
            if active:
                await asyncio.gather(*list(active), return_exceptions=True)
        finally:
            if path.exists() and path.lstat().st_ino == inode:
                path.unlink()


def stop_on_signal():
    stop = asyncio.Event()
    for sig in (signal.SIGTERM, signal.SIGINT):
        asyncio.get_running_loop().add_signal_handler(sig, stop.set)
    return stop


def multiplex_commands(command, control_path):
    base = command[:-3]  # SSH options, before "--", destination and forced command.
    destination, forced = command[-2:]
    control = ["-S", str(control_path)]
    master = ["/usr/bin/setpriv", "--pdeathsig", "TERM", "--", *base, *control,
              "-M", "-N", "-o", "ControlPersist=no", "-o", "ServerAliveInterval=5",
              "-o", "ServerAliveCountMax=2", "--", destination]
    # A missing master must fail closed. OpenSSH otherwise retries a direct connection.
    channel = [*base, *control, "-o", "ControlMaster=no", "-o", "ProxyCommand=/bin/false",
               "--", destination, forced]
    return master, channel


async def multiplexed_bridge(path, command, persistent_channels=0):
    private_directory(path.parent)
    stop = stop_on_signal()
    # Only this bridge may create or reuse this master's socket, even across overlapping runs.
    with tempfile.TemporaryDirectory(prefix="mux-", dir=path.parent) as directory:
        control = Path(directory) / "s"
        master_cmd, channel = multiplex_commands(command, control)
        master = await asyncio.create_subprocess_exec(
            *master_cmd, stdin=asyncio.subprocess.DEVNULL, stdout=asyncio.subprocess.DEVNULL,
        )
        async def watch():
            await master.wait()
            stop.set()
        watcher = asyncio.create_task(watch())
        pool = ChannelPool(channel, persistent_channels) if persistent_channels else None
        try:
            async def ready():
                while not control.is_socket():
                    if stop.is_set():
                        raise ConnectionError("SSH master unavailable")
                    await asyncio.sleep(0.025)
            await asyncio.wait_for(ready(), 8)
            if pool is not None:
                await pool.start()
            await serve(path, channel, stop, pool)
        finally:
            if pool is not None:
                await pool.close()
            if master.returncode is None:
                try:
                    master.terminate()
                except ProcessLookupError:
                    pass
            await watcher


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--socket", type=Path, required=True)
    parser.add_argument("--identity", type=Path, required=True)
    parser.add_argument("--known-hosts", type=Path, required=True)
    parser.add_argument("--destination", required=True)
    parser.add_argument("--port", type=int, default=22)
    parser.add_argument("--multiplex", action="store_true",
                        help="share one pinned SSH connection during a revocable broker lease")
    parser.add_argument("--persistent-channels", type=int, choices=range(1, 5), default=0,
                        help="reuse restricted SSH receivers under a revocable lease")
    args = parser.parse_args()
    os.umask(0o077)
    if args.persistent_channels and not args.multiplex:
        parser.error("--persistent-channels requires --multiplex")
    command = ssh_command(args.identity, args.known_hosts, args.destination, args.port)
    asyncio.run(multiplexed_bridge(args.socket, command, args.persistent_channels) if args.multiplex
                else serve(args.socket, command))
