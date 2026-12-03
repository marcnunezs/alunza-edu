"""OpenSSH forced command. Relay one broker request to an operator-pinned UDS."""
import argparse
from contextlib import closing
import http.client
import json
import math
import os
from pathlib import Path
import re
import signal
import socket
import sqlite3
import stat
import sys
import time
import uuid


ROUTES = {'/inspect', '/prepare', '/start', '/status', '/cleanup'}
MAX_BODY = 2097152
MAX_RESPONSE = 1048576
MAX_HEADER = 16384
COMMAND = 'alunza-broker-v1'
STREAM_COMMAND = 'alunza-broker-stream-v1'
STREAM_READY = b'ALUNZA-STREAM/1\n'


class Rejected(ValueError):
    pass


def require(condition, code):
    if not condition:
        raise Rejected(code)


def read_request(stream):
    first = stream.readline(256)
    match = re.fullmatch(rb'POST (/[a-z]+) HTTP/1\.[01]\r\n', first)
    require(match is not None, 'REQUEST_REJECTED')
    path = match.group(1).decode('ascii')
    require(path in ROUTES, 'ROUTE_REJECTED')
    headers = {}
    size = len(first)
    while True:
        line = stream.readline(MAX_HEADER + 1)
        size += len(line)
        require(line.endswith(b'\r\n') and size <= MAX_HEADER, 'HEADER_REJECTED')
        if line == b'\r\n':
            break
        header = re.fullmatch(rb'([A-Za-z0-9-]+):[ \t]*([^\x00-\x1f\x7f]*)\r\n', line)
        require(header is not None, 'HEADER_REJECTED')
        name = header.group(1).lower()
        require(name not in headers, 'HEADER_REJECTED')
        headers[name] = header.group(2).strip()
    require(b'transfer-encoding' not in headers and
            headers.get(b'content-type', b'').lower() == b'application/json', 'HEADER_REJECTED')
    raw_length = headers.get(b'content-length', b'')
    require(re.fullmatch(rb'[0-9]{1,7}', raw_length), 'LENGTH_REJECTED')
    length = int(raw_length)
    require(0 < length <= MAX_BODY, 'LENGTH_REJECTED')
    body = stream.read(length)
    require(len(body) == length, 'BODY_INCOMPLETE')
    return path, body


def record_offer(ledger, route, body, maximum):
    payload = json.loads(body)
    require(isinstance(payload, dict), 'IDENTITY_REJECTED')
    pair = tuple(payload.get(name) for name in ('executionId', 'creationId'))
    for key in pair:
        require(isinstance(key, str) and re.fullmatch(r'[0-9a-f-]{36}', key) and
                str(uuid.UUID(key)) == key, 'IDENTITY_REJECTED')
    with closing(sqlite3.connect(ledger, timeout=3)) as db, db:
        db.execute('BEGIN IMMEDIATE')
        db.execute('CREATE TABLE IF NOT EXISTS offers (id TEXT PRIMARY KEY, creation TEXT NOT NULL)')
        db.execute('CREATE TABLE IF NOT EXISTS starts (id TEXT PRIMARY KEY)')
        reserved = db.execute('SELECT creation FROM offers WHERE id=?', pair[:1]).fetchone()
        if reserved:
            require(reserved[0] == pair[1], 'IDENTITY_REJECTED')
        if route == '/prepare' and not reserved:
            require(db.execute('SELECT count(*) FROM offers').fetchone()[0] < maximum, 'CAMPAIGN_OFFER_LIMIT')
            # Retain the reservation across a lost reply. A retry may use the same identity.
            db.execute('INSERT INTO offers VALUES (?, ?)', pair)
        if route == '/start':
            require(reserved is not None, 'CAMPAIGN_RESERVATION_REQUIRED')
            db.execute('INSERT OR IGNORE INTO starts VALUES (?)', pair[:1])


def admission_open(ledger, maximum, expires):
    if time.time() + 60 >= expires:
        return False
    if not ledger.exists():
        return True
    with closing(sqlite3.connect(ledger, timeout=3)) as db, db:
        db.execute('BEGIN IMMEDIATE')
        db.execute('CREATE TABLE IF NOT EXISTS offers (id TEXT PRIMARY KEY, creation TEXT NOT NULL)')
        return db.execute('SELECT count(*) FROM offers').fetchone()[0] < maximum


def enforce_window(route, now, expires):
    require(now < expires, 'WINDOW_CLOSED')
    # Leave the full existing external lifetime for a newly admitted VM.
    if route in ('/prepare', '/start'):
        require(now + 60 < expires, 'WINDOW_CLOSING')


def relay(path, body, socket_path, expires):
    class Broker(http.client.HTTPConnection):
        def connect(self):
            self.sock = socket.socket(socket.AF_UNIX, socket.SOCK_STREAM)
            self.sock.settimeout(self.timeout)
            self.sock.connect(str(socket_path))

    connection = Broker('localhost', timeout=min(40.0, max(0.1, expires - time.time())))
    try:
        connection.request('POST', path, body, {'Content-Type': 'application/json'})
        response = connection.getresponse()
        data = response.read(MAX_RESPONSE + 1)
        require(response.status in (200, 409) and len(data) <= MAX_RESPONSE, 'BROKER_RESPONSE_REJECTED')
        return response.status, data
    finally:
        connection.close()


def check_socket(socket_path, ledger):
    directory = socket_path.parent
    info = directory.lstat()
    require(directory.resolve() == directory and stat.S_ISDIR(info.st_mode) and
            stat.S_IMODE(info.st_mode) == 0o700 and info.st_uid == os.getuid(), 'PRIVATE_DIRECTORY_REQUIRED')
    info = socket_path.lstat()
    require(stat.S_ISSOCK(info.st_mode) and stat.S_IMODE(info.st_mode) == 0o600 and
            info.st_uid == os.getuid() and ledger.parent == directory and ledger.name == 'ssh-starts.db',
            'SOCKET_REJECTED')


def check_lease(lease, directory):
    if lease is None:
        return
    require(lease.parent == directory and lease.name == 'channel.lease', 'LEASE_REJECTED')
    try:
        info = lease.lstat()
    except FileNotFoundError:
        raise Rejected('LEASE_REVOKED') from None
    require(stat.S_ISREG(info.st_mode) and stat.S_IMODE(info.st_mode) == 0o600 and
            info.st_uid == os.getuid() and info.st_nlink == 1, 'LEASE_REJECTED')


def authorize(args, command):
    require(os.environ.get('SSH_ORIGINAL_COMMAND') == command, 'COMMAND_REJECTED')
    require(args.expires > time.time() and args.maximum >= 1, 'WINDOW_CLOSED')
    if args.lease_file:
        check_lease(args.lease_file, args.socket.parent)
    check_socket(args.socket, args.ledger)


def handle(args, source, command=COMMAND):
    authorize(args, command)
    route, body = read_request(source)
    if args.lease_file:
        check_lease(args.lease_file, args.socket.parent)
    enforce_window(route, time.time(), args.expires)
    if route in ('/prepare', '/start'):
        record_offer(args.ledger, route, body, args.maximum)
    status, data = relay(route, body, args.socket, args.expires)
    if route == '/inspect' and status == 200 and not admission_open(args.ledger, args.maximum, args.expires):
        value = json.loads(data)
        if value.get('capacity') == 'READY':
            value['capacity'] = 'BUSY'
            data = json.dumps(value, separators=(',', ':')).encode('utf-8')
    return status, data


def respond(args, source, target, command):
    try:
        status, data = handle(args, source, command)
    except (OSError, ValueError, sqlite3.Error, http.client.HTTPException, RecursionError) as error:
        status = 409
        data = json.dumps({'error': str(error) if isinstance(error, Rejected) else 'RELAY_REJECTED'}).encode('ascii')
    header = ('HTTP/1.1 '+str(status)+' '+('OK' if status == 200 else 'Conflict')+
              '\r\nConnection: close\r\nContent-Type: application/json\r\nContent-Length: '+str(len(data))+'\r\n\r\n')
    target.write(header.encode('ascii') + data)
    target.flush()
    return status


def serve_channel(args, source, target):
    require(args.persistent and args.lease_file is not None, 'LEASE_REQUIRED')
    authorize(args, STREAM_COMMAND)
    target.write(STREAM_READY)
    target.flush()
    while time.time() < args.expires:
        signal.alarm(max(1, math.ceil(args.expires - time.time())))
        tag = source.readline(34)
        if not tag:
            return
        require(re.fullmatch(rb'[0-9a-f]{32}\n', tag), 'FRAME_ID_REJECTED')
        signal.alarm(min(45, max(1, math.ceil(args.expires - time.time()))))
        target.write(tag)
        # Never resume a stream after a rejected or partially parsed frame.
        if respond(args, source, target, STREAM_COMMAND) != 200:
            return


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--socket', type=Path, required=True)
    parser.add_argument('--ledger', type=Path, required=True)
    parser.add_argument('--expires', type=int, required=True)
    parser.add_argument('--maximum', type=int, required=True)
    parser.add_argument('--lease-file', type=Path)
    parser.add_argument('--persistent', action='store_true')
    args = parser.parse_args()
    os.umask(0o077)
    signal.alarm(45)
    if os.environ.get('SSH_ORIGINAL_COMMAND') == STREAM_COMMAND:
        try:
            serve_channel(args, sys.stdin.buffer, sys.stdout.buffer)
        except (OSError, Rejected):
            raise SystemExit(1) from None
    else:
        respond(args, sys.stdin.buffer, sys.stdout.buffer, COMMAND)


if __name__ == '__main__':
    main()
