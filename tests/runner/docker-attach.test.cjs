const http = require('node:http');
const { setImmediate } = require('node:timers');
const { randomUUID } = require('node:crypto');
const { join } = require('node:path');
const { tmpdir } = require('node:os');

let engine;
beforeAll(async () => {
  engine = await import('../../infra/runner/docker-engine.mjs');
});

test('prepared channels start without input and require fresh authority before their only consumption', async () => {
  const id = 'a'.repeat(64);
  await withDaemon(
    {
      handleRequest(req, res) {
        if (!req.url.endsWith('/json')) return false;
        res.end(JSON.stringify({ Id: id, State: { Running: true, Pid: 123 } }));
        return true;
      },
    },
    async (state) => {
      const prepared = await engine.enginePrepareAttach(
        state.socketPath,
        '1.45',
        'prepared-fixture',
        { containerId: id, expiresAtMs: Date.now() + 60000 },
      );
      expect(prepared.usable()).toBe(true);
      expect(state.input).toEqual([]);
      const authority = deferred();
      const requested = deferred();
      const result = prepared.consume('synthetic-input', {
        deadlineMs: Date.now() + 2000,
        beforeSend: () => {
          requested.resolve();
          return authority.promise;
        },
      });
      await requested.promise;
      expect(state.input).toEqual([]);
      authority.resolve();
      await expect(result).resolves.toMatchObject({
        stdout: 'result',
        exitCode: 0,
      });
      expect(Buffer.concat(state.input).toString()).toBe('synthetic-input');
      await expect(
        prepared.consume('again', {
          deadlineMs: Date.now() + 1000,
          beforeSend: async () => {},
        }),
      ).rejects.toThrow();
      expect(
        state.requests.filter((r) => r.url.endsWith('/start')),
      ).toHaveLength(1);
    },
  );
});

test('late authorization cannot send input after a prepared capsule deadline', async () => {
  const id = 'b'.repeat(64);
  await withDaemon(
    {
      handleRequest(req, res) {
        if (!req.url.endsWith('/json')) return false;
        res.end(JSON.stringify({ Id: id, State: { Running: true, Pid: 123 } }));
        return true;
      },
    },
    async (state) => {
      const prepared = await engine.enginePrepareAttach(
        state.socketPath,
        '1.45',
        'prepared-fixture',
        { containerId: id, expiresAtMs: Date.now() + 60000 },
      );
      const authority = deferred();
      await expect(
        prepared.consume('never-dispatched', {
          deadlineMs: Date.now() + 35,
          beforeSend: () => authority.promise,
        }),
      ).rejects.toThrow();
      authority.resolve();
      await new Promise((resolve) => setImmediate(resolve));
      expect(state.input).toEqual([]);
      expect(prepared.usable()).toBe(false);
    },
  );
});

function frame(type, value = Buffer.alloc(0)) {
  const body = Buffer.isBuffer(value) ? value : Buffer.from(value);
  const header = Buffer.alloc(8);
  header[0] = type;
  header.writeUInt32BE(body.length, 4);
  return Buffer.concat([header, body]);
}

function deferred() {
  let resolve;
  const promise = new Promise((done) => {
    resolve = done;
  });
  return { promise, resolve };
}

// This is a protocol fixture, not Docker. It uses real local named pipes on
// Windows (Unix sockets elsewhere), so input EOF crosses the same Node IPC
// boundary as production. No student code or container is run by these tests.
async function withDaemon(options, action) {
  const socketPath =
    process.platform === 'win32'
      ? `\\\\.\\pipe\\alunza-attach-${randomUUID()}`
      : join(tmpdir(), `alunza-attach-${randomUUID()}.sock`);
  const sockets = new Set();
  const timers = new Set();
  const stages = new Map();
  const attachmentClosures = [];
  const state = {
    socketPath,
    events: [],
    requests: [],
    input: [],
    output: null,
    stdin: null,
    errors: [],
    stage(name) {
      if (!stages.has(name)) stages.set(name, deferred());
      return stages.get(name).promise;
    },
    mark(name) {
      this.events.push(name);
      if (!stages.has(name)) stages.set(name, deferred());
      stages.get(name).resolve();
    },
    delay(ms, callback) {
      const timer = setTimeout(() => {
        timers.delete(timer);
        callback();
      }, ms);
      timers.add(timer);
    },
  };
  const server = http.createServer({ allowHalfOpen: true }, (req, res) => {
    state.requests.push({ method: req.method, url: req.url });
    if (options.handleRequest?.(req, res)) return;
    if (req.url.endsWith('/wait?condition=not-running')) {
      state.mark('wait');
      state.replyWait = (body = { StatusCode: 0 }) => {
        res.writeHead(options.waitStatus ?? 200, {
          'Content-Type': 'application/json',
        });
        res.end(JSON.stringify(body));
        state.mark('wait-response');
      };
      if (options.hold === 'wait') return;
      if (options.dropWait) {
        res.destroy();
        return;
      }
      state.replyWait(options.waitBody);
      return;
    }
    state.mark('start');
    if (options.hold === 'start') return;
    if (options.dropStart) {
      res.destroy();
      return;
    }
    if (options.replyStart) {
      options.replyStart(res);
      return;
    }
    res.writeHead(options.startStatus ?? 204);
    res.end();
    state.mark('start-response');
  });
  server.on('connection', (socket) => {
    sockets.add(socket);
    socket.on('error', () => {});
    socket.on('close', () => sockets.delete(socket));
  });
  server.on('upgrade', (req, socket, head) => {
    const url = new URL(req.url, 'http://local');
    const output = url.searchParams.get('stdout') === '1';
    const role = output ? 'output' : 'stdin';
    state.requests.push({ method: req.method, url: req.url });
    state[role] = socket;
    attachmentClosures.push(
      new Promise((resolve) => socket.once('close', resolve)),
    );
    socket.once('end', () => socket.end());
    socket.resume();
    state.mark(`${role}-attach`);
    if (head.length) state.errors.push('Unexpected bytes before HTTP upgrade');
    if (options.hold === `${role}-handshake`) return;
    if (options.rejectRole === role) {
      socket.end(options.rejection);
      return;
    }
    const headers = Buffer.from(
      'HTTP/1.1 101 Switching Protocols\r\n' +
        'Connection: Upgrade\r\nUpgrade: tcp\r\n' +
        'Content-Type: application/vnd.docker.raw-stream\r\n\r\n',
    );
    socket.write(
      Buffer.concat([
        headers,
        output ? (options.outputHead ?? Buffer.alloc(0)) : Buffer.alloc(0),
      ]),
    );
    if (output) return;
    socket.on('data', (chunk) => {
      state.input.push(chunk);
      state.mark('stdin-data');
    });
    socket.on('end', () => {
      state.mark('stdin-eof');
      socket.end();
      if (options.hold === 'stream') return;
      if (options.afterInput) options.afterInput(state);
      else state.output.end(frame(1, 'result'));
    });
    socket.resume();
  });
  await new Promise((resolve, reject) => {
    server.once('error', reject);
    server.listen(socketPath, resolve);
  });
  try {
    await action(state);
    expect(state.errors).toEqual([]);
    let closeDeadline;
    try {
      await Promise.race([
        Promise.all(attachmentClosures),
        new Promise((_, reject) => {
          closeDeadline = setTimeout(
            () => reject(new Error('Client left an attachment open')),
            1000,
          );
        }),
      ]);
    } finally {
      clearTimeout(closeDeadline);
    }
  } finally {
    for (const timer of timers) clearTimeout(timer);
    const closed = [...sockets].map(
      (socket) =>
        new Promise((resolve) => {
          socket.once('close', resolve);
          socket.destroy();
        }),
    );
    server.closeAllConnections();
    await Promise.all([
      ...closed,
      new Promise((resolve) => server.close(resolve)),
    ]);
    expect(sockets.size).toBe(0);
  }
}

function execute(state, options = {}) {
  return engine.engineStartAttach(state.socketPath, '1.45', 'fixture-capsule', {
    input: JSON.stringify({ code: 'module.exports.solve=()=>1', args: [] }),
    timeoutMs: 2000,
    ...options,
  });
}

test('an empty cold capsule sends only after the new budget and controls are available', async () => {
  await withDaemon({}, async (state) => {
    const waiting = deferred(),
      admitted = deferred(),
      checked = deferred(),
      ready = deferred();
    const result = execute(state, {
      input() {
        waiting.resolve();
        return admitted.promise;
      },
      beforeSend() {
        checked.resolve();
        return ready.promise;
      },
    });
    await waiting.promise;
    expect(state.events).toContain('start-response');
    expect(state.input).toEqual([]);
    admitted.resolve('current-budget');
    await checked.promise;
    expect(state.input).toEqual([]);
    ready.resolve();
    await expect(result).resolves.toMatchObject({ exitCode: 0 });
    expect(Buffer.concat(state.input).toString()).toBe('current-budget');
  });
});

test('cancelling a waiting cold capsule never sends its late input', async () => {
  await withDaemon({}, async (state) => {
    const waiting = deferred(),
      admitted = deferred();
    const controller = new AbortController();
    const authority = jest.fn();
    const result = execute(state, {
      signal: controller.signal,
      input() {
        waiting.resolve();
        return admitted.promise;
      },
      beforeSend: authority,
    });
    await waiting.promise;
    controller.abort();
    await expect(result).rejects.toThrow();
    admitted.resolve('cancelled');
    await new Promise((resolve) => setImmediate(resolve));
    expect(state.input).toEqual([]);
    expect(authority).not.toHaveBeenCalled();
  });
});

function expectTiming(events, phases) {
  expect(events.map((event) => event.phase)).toEqual(phases);
  for (const event of events) {
    expect(Object.keys(event).sort()).toEqual([
      'completed',
      'durationMs',
      'phase',
    ]);
    expect(typeof event.completed).toBe('boolean');
    expect(Number.isFinite(event.durationMs)).toBe(true);
    expect(event.durationMs).toBeGreaterThanOrEqual(0);
  }
}

function expectSuccessfulTiming(events) {
  expectTiming(events.slice(0, 4), [
    'attachOutput',
    'attachInput',
    'start',
    'send',
  ]);
  expectTiming(
    [...events.slice(4)].sort((left, right) =>
      left.phase.localeCompare(right.phase),
    ),
    ['streams', 'wait'],
  );
  expect(events.every((event) => event.completed)).toBe(true);
}

async function within(promise, message) {
  let timer;
  try {
    return await Promise.race([
      promise,
      new Promise((_, reject) => {
        timer = setTimeout(() => reject(new Error(message)), 500);
      }),
    ]);
  } finally {
    clearTimeout(timer);
  }
}

test.each([
  [
    'ATTACH_OUTPUT',
    {
      rejectRole: 'output',
      rejection: 'HTTP/1.1 403 Forbidden\r\nContent-Length: 0\r\n\r\n',
    },
  ],
  [
    'ATTACH_INPUT',
    {
      rejectRole: 'stdin',
      rejection: 'HTTP/1.1 403 Forbidden\r\nContent-Length: 0\r\n\r\n',
    },
  ],
  ['START', { startStatus: 500 }],
  ['STREAMS', { afterInput: ({ output }) => output.end(Buffer.from([1])) }],
  ['WAIT', { waitStatus: 500 }],
])(
  'the first reported driver failure is %s without leaking engine data',
  async (expected, options) => {
    await withDaemon(options, async (state) => {
      let first;
      await expect(
        execute(state, {
          observeFailure(label) {
            first ??= label;
            return Promise.reject(new Error('private observation failure'));
          },
        }),
      ).rejects.toThrow();
      expect(first).toBe(expected);
    });
  },
);

test('Attaches output and stdin before starting; input EOF preserves independent output and demultiplexes fragmented UTF-8', async () => {
  const letter = Buffer.from('á');
  const prefix = frame(
    1,
    Buffer.concat([Buffer.from('head:'), letter.subarray(0, 1)]),
  );
  const tail = Buffer.concat([
    frame(2, 'error:é'),
    frame(1, Buffer.concat([letter.subarray(1), Buffer.from(' fin🧪')])),
  ]);
  await withDaemon(
    {
      // The first stream frame shares the HTTP101 write and exercises upgrade head.
      outputHead: prefix,
      afterInput(state) {
        // Exceed libuv's 50ms pipe EOF grace: output must survive on its own pipe.
        state.delay(80, () => {
          let offset = 0;
          const send = () => {
            if (offset === tail.length) {
              state.mark('output-end');
              state.output.end();
              return;
            }
            const end = Math.min(offset + 3, tail.length);
            state.output.write(tail.subarray(offset, end));
            offset = end;
            setImmediate(send);
          };
          send();
        });
      },
    },
    async (state) => {
      const timings = [];
      await expect(
        execute(state, { observeTiming: (event) => timings.push(event) }),
      ).resolves.toEqual({
        stdout: 'head:á fin🧪',
        stderr: 'error:é',
        exitCode: 0,
      });
      expectSuccessfulTiming(timings);
      expect(state.events.slice(0, 4)).toEqual([
        'output-attach',
        'stdin-attach',
        'start',
        'start-response',
      ]);
      expect(state.events.indexOf('stdin-data')).toBeGreaterThan(
        state.events.indexOf('start-response'),
      );
      expect(state.events.indexOf('output-end')).toBeGreaterThan(
        state.events.indexOf('stdin-eof'),
      );
      expect(Buffer.concat(state.input).toString()).toBe(
        JSON.stringify({ code: 'module.exports.solve=()=>1', args: [] }),
      );
      expect(state.requests).toEqual([
        {
          method: 'POST',
          url: '/v1.45/containers/fixture-capsule/attach?stream=1&logs=0&stdin=0&stdout=1&stderr=1',
        },
        {
          method: 'POST',
          url: '/v1.45/containers/fixture-capsule/attach?stream=1&logs=0&stdin=1&stdout=0&stderr=0',
        },
        { method: 'POST', url: '/v1.45/containers/fixture-capsule/start' },
        {
          method: 'POST',
          url: '/v1.45/containers/fixture-capsule/wait?condition=not-running',
        },
      ]);
    },
  );
});

test('Accepts coalesced stdout/stderr frames at the exact combined byte limit', async () => {
  await withDaemon(
    {
      afterInput: ({ output }) =>
        output.end(Buffer.concat([frame(1, 'abc'), frame(2, 'dé'), frame(1)])),
    },
    async (state) => {
      await expect(execute(state, { maxBytes: 6 })).resolves.toEqual({
        stdout: 'abc',
        stderr: 'dé',
        exitCode: 0,
      });
    },
  );
});

test.each([
  ['partial header', Buffer.from([1, 0, 0])],
  ['partial payload', frame(1, 'abc').subarray(0, 10)],
  ['stdin frame', frame(0, 'untrusted')],
  ['unknown frame type', frame(3, 'untrusted')],
  ['reserved header bytes', Buffer.from([1, 1, 0, 0, 0, 0, 0, 0])],
  [
    'length larger than budget',
    Buffer.from([1, 0, 0, 0, 0xff, 0xff, 0xff, 0xff]),
  ],
  [
    'combined stdout/stderr overflow',
    Buffer.concat([frame(1, '12345'), frame(2, '6789')]),
  ],
  ['unbounded empty-frame overhead', Buffer.alloc(8 * 8194).fill(frame(1))],
])('Rejects %s without returning partial output', async (_label, bytes) => {
  await withDaemon(
    { afterInput: ({ output }) => output.end(bytes) },
    async (state) => {
      await expect(execute(state, { maxBytes: 8 })).rejects.toThrow(
        'Local Docker attachment failed',
      );
      expect(state.events.filter((event) => event === 'start')).toHaveLength(1);
    },
  );
});

test.each([
  ['ordinary HTTP response', 'HTTP/1.1 200 OK\r\nContent-Length: 2\r\n\r\n{}'],
  [
    'missing content type',
    'HTTP/1.1 101 Switching Protocols\r\nConnection: Upgrade\r\nUpgrade: tcp\r\n\r\n',
  ],
  [
    'wrong content type',
    'HTTP/1.1 101 Switching Protocols\r\nConnection: Upgrade\r\nUpgrade: tcp\r\nContent-Type: text/plain\r\n\r\n',
  ],
  [
    'wrong protocol',
    'HTTP/1.1 101 Switching Protocols\r\nConnection: Upgrade\r\nUpgrade: websocket\r\nContent-Type: application/vnd.docker.raw-stream\r\n\r\n',
  ],
])('Requires a valid attachment upgrade: %s', async (_label, rejection) => {
  await withDaemon({ rejectRole: 'output', rejection }, async (state) => {
    await expect(execute(state)).rejects.toThrow(
      'Local Docker attachment failed',
    );
    expect(state.events).toEqual(['output-attach']);
    expect(state.input).toEqual([]);
  });
});

test('Rejecting the stdin upgrade releases the already attached output without starting', async () => {
  await withDaemon(
    {
      rejectRole: 'stdin',
      rejection: 'HTTP/1.1 403 Forbidden\r\nContent-Length: 0\r\n\r\n',
    },
    async (state) => {
      const timings = [];
      await expect(
        execute(state, { observeTiming: (event) => timings.push(event) }),
      ).rejects.toThrow('Local Docker attachment failed');
      expectTiming(timings, ['attachOutput', 'attachInput']);
      expect(timings.map((event) => event.completed)).toEqual([true, false]);
      expect(state.events).toEqual(['output-attach', 'stdin-attach']);
      expect(state.input).toEqual([]);
    },
  );
});

test.each(['output-handshake', 'stdin-handshake', 'start', 'stream', 'wait'])(
  'Cancellation during %s stops the exchange without retries',
  async (hold) => {
    await withDaemon({ hold }, async (state) => {
      const controller = new AbortController();
      const timings = [];
      const pending = execute(state, {
        signal: controller.signal,
        observeTiming: (event) => timings.push(event),
      });
      const rejected = expect(pending).rejects.toThrow();
      const reached =
        hold === 'stream' ? 'stdin-eof' : hold.replace('-handshake', '-attach');
      await state.stage(reached);
      controller.abort();
      await rejected;
      const phase = {
        'output-handshake': 'attachOutput',
        'stdin-handshake': 'attachInput',
        start: 'start',
        stream: 'streams',
        wait: 'wait',
      }[hold];
      expect(timings.find((event) => event.phase === phase)).toMatchObject({
        phase,
        completed: false,
      });
      expect(state.events.filter((event) => event === 'start')).toHaveLength(
        ['start', 'stream', 'wait'].includes(hold) ? 1 : 0,
      );
    });
  },
);

test.each(['output-handshake', 'stdin-handshake', 'start', 'stream', 'wait'])(
  'Deadline during %s stops the exchange without retries',
  async (hold) => {
    await withDaemon({ hold }, async (state) => {
      await expect(execute(state, { timeoutMs: 200 })).rejects.toThrow();
      const reached =
        hold === 'stream' ? 'stdin-eof' : hold.replace('-handshake', '-attach');
      expect(state.events).toContain(reached);
      expect(state.events.filter((event) => event === 'start')).toHaveLength(
        ['start', 'stream', 'wait'].includes(hold) ? 1 : 0,
      );
    });
  },
);

test('A lost POST start response never retries start or delivers input', async () => {
  await withDaemon({ dropStart: true }, async (state) => {
    const timings = [];
    const observeStartFailure = jest.fn();
    await expect(
      execute(state, {
        observeTiming: (event) => timings.push(event),
        observeStartFailure,
      }),
    ).rejects.toThrow('Local Docker request failed');
    expectTiming(timings, ['attachOutput', 'attachInput', 'start']);
    expect(timings.map((event) => event.completed)).toEqual([
      true,
      true,
      false,
    ]);
    expect(state.events).toEqual(['output-attach', 'stdin-attach', 'start']);
    expect(state.input).toEqual([]);
    expect(observeStartFailure.mock.calls).toEqual([
      [
        {
          httpStatus: null,
          outcome: 'SOCKET_ERROR',
          runtimeCause: null,
          containerState: 'unknown',
          hasStarted: null,
          oomKilled: null,
        },
      ],
    ]);
  });
});

test.each([304, 404, 500])(
  'A start status %i fails without delivering input',
  async (startStatus) => {
    await withDaemon({ startStatus }, async (state) => {
      const observeStartFailure = jest.fn();
      await expect(execute(state, { observeStartFailure })).rejects.toThrow(
        'Docker start failed',
      );
      expect(observeStartFailure.mock.calls).toEqual([
        [
          {
            httpStatus: startStatus,
            outcome: 'HTTP_RESPONSE',
            runtimeCause: null,
            containerState: 'unknown',
            hasStarted: null,
            oomKilled: null,
          },
        ],
      ]);
      expect(state.events.filter((event) => event === 'start')).toHaveLength(1);
      expect(state.input).toEqual([]);
    });
  },
);

test.each([
  [
    400,
    'OCI runtime create failed: exec /PRIVATE_FILE: permission denied',
    'PERMISSION',
  ],
  [400, 'invalid runtime option PRIVATE_OPTION', null],
  [403, 'OCI runtime create failed: operation not permitted', 'PERMISSION'],
  [304, 'permission denied', null],
  [302, 'permission denied', null],
])(
  'HTTP %i start errors expose only known runtime symptoms (%s)',
  async (status, message, cause) => {
    await withDaemon(
      {
        replyStart(res) {
          res.writeHead(status);
          res.end(JSON.stringify({ message }));
        },
      },
      async (state) => {
        const observeStartFailure = jest.fn();
        await expect(execute(state, { observeStartFailure })).rejects.toThrow(
          'Docker start failed',
        );
        expect(observeStartFailure.mock.calls).toEqual([
          [
            {
              httpStatus: status,
              outcome: 'HTTP_RESPONSE',
              runtimeCause: cause,
              containerState: 'unknown',
              hasStarted: null,
              oomKilled: null,
            },
          ],
        ]);
        expect(state.events.filter((e) => e === 'start')).toHaveLength(1);
        expect(state.input).toEqual([]);
      },
    );
  },
);

test.each([
  ['truncated', 'INCOMPLETE_RESPONSE'],
  ['invalid-json', 'INVALID_RESPONSE'],
  ['oversized', 'RESPONSE_LIMIT'],
])(
  'start with 500 headers and %s reply preserves both facts',
  async (mode, outcome) => {
    await withDaemon(
      {
        replyStart(res) {
          if (mode === 'truncated') {
            res.writeHead(500, { 'Content-Length': '100' });
            res.write('{');
            res.socket.end();
          } else {
            res.writeHead(500);
            res.end(
              mode === 'invalid-json' ? '{PRIVATE_INVALID' : 'x'.repeat(524289),
            );
          }
        },
      },
      async (state) => {
        const observeStartFailure = jest.fn();
        await expect(execute(state, { observeStartFailure })).rejects.toThrow(
          'Local Docker request failed',
        );
        expect(observeStartFailure.mock.calls).toEqual([
          [
            {
              httpStatus: 500,
              outcome,
              runtimeCause: null,
              containerState: 'unknown',
              hasStarted: null,
              oomKilled: null,
            },
          ],
        ]);
        expect(state.events.filter((e) => e === 'start')).toHaveLength(1);
        expect(state.input).toEqual([]);
      },
    );
  },
);

test.each(['cancelled', 'deadline'])(
  'a %s START never spends time observing or resending',
  async (mode) => {
    await withDaemon({ hold: 'start' }, async (state) => {
      const controller = new AbortController();
      const observeStartFailure = jest.fn();
      const outcome = execute(state, {
        signal: controller.signal,
        timeoutMs: mode === 'deadline' ? 300 : 2000,
        observeStartFailure,
        ownedContainerId: 'b'.repeat(64),
      });
      const checked = expect(outcome).rejects.toThrow();
      await state.stage('start');
      if (mode === 'cancelled') controller.abort();
      await checked;
      expect(observeStartFailure.mock.calls).toEqual([
        [
          {
            httpStatus: null,
            outcome: mode === 'deadline' ? 'DEADLINE' : 'CANCELLED',
            runtimeCause: null,
            containerState: 'unknown',
            hasStarted: null,
            oomKilled: null,
          },
        ],
      ]);
      expect(state.requests.filter((r) => r.method === 'GET')).toEqual([]);
      expect(state.events.filter((e) => e === 'start')).toHaveLength(1);
      expect(state.input).toEqual([]);
    });
  },
);

test.each(['malformed status line', 'invalid status number'])(
  '%s is an invalid response without a usable HTTP status',
  async (kind) => {
    await withDaemon(
      {
        replyStart(res) {
          res.socket.end(
            kind === 'malformed status line'
              ? 'INVALID_PRIVATE_STATUS\r\n\r\n'
              : 'HTTP/1.1 999 UNKNOWN\r\nContent-Length: 0\r\n\r\n',
          );
        },
      },
      async (state) => {
        const observeStartFailure = jest.fn();
        await expect(execute(state, { observeStartFailure })).rejects.toThrow();
        expect(observeStartFailure.mock.calls).toEqual([
          [
            {
              httpStatus: null,
              outcome: 'INVALID_RESPONSE',
              runtimeCause: null,
              containerState: 'unknown',
              hasStarted: null,
              oomKilled: null,
            },
          ],
        ]);
        expect(state.input).toEqual([]);
      },
    );
  },
);

test('an attachment failure racing the start reply remains the first phase', async () => {
  await withDaemon({ hold: 'start' }, async (state) => {
    const phases = [];
    const failed = execute(state, {
      ownedContainerId: 'b'.repeat(64),
      observeFailure: (phase) => phases.push(phase),
      observeStartFailure: jest.fn(),
    });
    const checked = expect(failed).rejects.toThrow();
    await state.stage('start');
    state.output.end(frame(9, 'invalid private data'));
    await checked;
    expect(phases[0]).toBe('STREAMS');
    expect(state.requests.filter((r) => r.method === 'GET')).toEqual([]);
    expect(state.events.filter((e) => e === 'start')).toHaveLength(1);
    expect(state.input).toEqual([]);
  });
});

test('a failed HTTP start near the shared deadline preserves time for cleanup', async () => {
  await withDaemon({ startStatus: 500 }, async (state) => {
    const observeStartFailure = jest.fn();
    await expect(
      execute(state, {
        deadlineMs: Date.now() + 350,
        ownedContainerId: 'b'.repeat(64),
        observeStartFailure,
      }),
    ).rejects.toThrow('Docker start failed');
    expect(observeStartFailure.mock.calls).toEqual([
      [
        {
          httpStatus: 500,
          outcome: 'HTTP_RESPONSE',
          runtimeCause: null,
          containerState: 'unknown',
          hasStarted: null,
          oomKilled: null,
        },
      ],
    ]);
    expect(state.requests.filter((r) => r.method === 'GET')).toEqual([]);
    expect(state.input).toEqual([]);
  });
});

test('Input byte limit is inclusive and rejects oversized UTF-8 or prior cancellation before any IPC', async () => {
  await withDaemon({}, async (state) => {
    await expect(execute(state, { input: 'é'.repeat(131073) })).rejects.toThrow(
      'Invalid Docker attachment input',
    );
    const controller = new AbortController();
    controller.abort();
    await expect(
      execute(state, { signal: controller.signal }),
    ).rejects.toThrow();
    expect(state.requests).toEqual([]);
    await expect(
      execute(state, { input: 'é'.repeat(131072) }),
    ).resolves.toEqual({ stdout: 'result', stderr: '', exitCode: 0 });
    expect(Buffer.concat(state.input).byteLength).toBe(262144);
    expect(Buffer.concat(state.input).toString()).toBe('é'.repeat(131072));
  });
});

test.each([
  ['running after lost response', 'running', true, null],
  ['missing after 404', 'absent', null, null],
  ['cgroup failure and failed cleanup', 'created', false, 'CGROUP'],
  ['unknown state after mount failure', 'unknown', null, 'MOUNT'],
  ['unrecognized start permission', 'created', false, 'PERMISSION'],
  ['identity mismatch', 'unknown', null, null],
  ['own observation fails', 'unknown', null, null],
])(
  'the capsule observes its own failed start: %s',
  async (mode, containerState, hasStarted, runtimeCause) => {
    const id = 'b'.repeat(64);
    const executionId = randomUUID();
    let config,
      removed = false,
      observations = 0;
    const startStatus = mode === 'missing after 404' ? 404 : 500;
    const messages = {
      CGROUP:
        'runc create failed: unable to apply cgroup configuration: private-cgroup',
      MOUNT: 'error mounting private-source on private-target',
      PERMISSION: 'exec private-file: permission denied',
    };
    await withDaemon(
      {
        dropStart: mode === 'running after lost response',
        replyStart(res) {
          res.writeHead(startStatus);
          res.end(
            JSON.stringify({
              message: messages[runtimeCause] ?? 'UNKNOWN_PRIVATE_ERROR',
            }),
          );
        },
        handleRequest(req, res) {
          const path = new URL(req.url, 'http://local').pathname;
          if (path === '/version') {
            res.end(
              JSON.stringify({ ApiVersion: '1.41', MinAPIVersion: '1.12' }),
            );
          } else if (path === '/v1.41/containers/create') {
            let body = '';
            req.on('data', (chunk) => {
              body += chunk;
            });
            req.on('end', () => {
              config = JSON.parse(body);
              res.writeHead(201);
              res.end(JSON.stringify({ Id: id }));
            });
          } else if (req.method === 'DELETE') {
            removed = true;
            res.writeHead(
              mode === 'cgroup failure and failed cleanup' ? 500 : 204,
            );
            res.end();
          } else if (path === '/v1.41/containers/' + id + '/json') {
            observations++;
            if (mode === 'own observation fails') res.destroy();
            else if (mode === 'missing after 404') {
              res.writeHead(404);
              res.end();
            } else
              res.end(
                JSON.stringify({
                  Id: id,
                  State: {
                    Status:
                      mode === 'unknown state after mount failure'
                        ? 'PRIVATE_STATUS'
                        : containerState,
                    StartedAt: hasStarted
                      ? '2026-01-01T00:00:01.000000000Z'
                      : '0001-01-01T00:00:00Z',
                    OOMKilled: false,
                    Error: 'PRIVATE_ERROR',
                  },
                  PRIVATE_GLOBAL_CONFIGURATION: 'PRIVATE_VALUE',
                }),
              );
          } else if (path.endsWith('/json')) {
            if (removed) {
              res.writeHead(404);
              res.end();
            } else
              res.end(
                JSON.stringify({
                  Id: mode === 'identity mismatch' ? 'f'.repeat(64) : id,
                  Config: config,
                  HostConfig: config.HostConfig,
                }),
              );
          } else return false;
          return true;
        },
      },
      async (state) => {
        const oldHost = process.env.DOCKER_HOST,
          oldContext = process.env.DOCKER_CONTEXT;
        process.env.DOCKER_HOST =
          process.platform === 'win32'
            ? 'npipe://' + state.socketPath.replaceAll('\\', '/')
            : 'unix://' + state.socketPath;
        delete process.env.DOCKER_CONTEXT;
        try {
          await jest.isolateModulesAsync(async () => {
            const { runCapsule } =
              await import('../../infra/runner/capsule.mjs');
            const failures = [],
              details = [];
            await expect(
              runCapsule(
                { executionId, code: 'PRIVATE_STUDENT' },
                {
                  image: 'sha256:' + 'a'.repeat(64),
                  observeFailure: (phase) => failures.push(phase),
                  observeStartFailure(detail) {
                    details.push(detail);
                    return Promise.reject(new Error('PRIVATE_OBSERVER'));
                  },
                },
              ),
            ).rejects.toThrow();
            expect(failures[0]).toBe('START');
            if (mode === 'cgroup failure and failed cleanup')
              expect(failures).toContain('CONTAINER_CLEANUP');
            expect(details).toEqual([
              {
                httpStatus:
                  mode === 'running after lost response' ? null : startStatus,
                outcome:
                  mode === 'running after lost response'
                    ? 'SOCKET_ERROR'
                    : 'HTTP_RESPONSE',
                runtimeCause,
                containerState,
                hasStarted,
                oomKilled: hasStarted === null ? null : false,
              },
            ]);
          });
        } finally {
          if (oldHost === undefined) delete process.env.DOCKER_HOST;
          else process.env.DOCKER_HOST = oldHost;
          if (oldContext === undefined) delete process.env.DOCKER_CONTEXT;
          else process.env.DOCKER_CONTEXT = oldContext;
        }
        expect(observations).toBe(mode === 'identity mismatch' ? 0 : 1);
        expect(removed).toBe(true);
        expect(state.requests.slice(-2).map((r) => r.method)).toEqual([
          'DELETE',
          'GET',
        ]);
        expect(state.events.filter((e) => e === 'start')).toHaveLength(1);
        expect(state.input).toEqual([]);
      },
    );
  },
);

test.each([
  { maxBytes: 0 },
  { maxBytes: -1 },
  { maxBytes: 1.5 },
  { maxBytes: 524289 },
  { maxBytes: Infinity },
  { maxBytes: NaN },
  { timeoutMs: 0 },
  { timeoutMs: 30001 },
  { timeoutMs: Infinity },
  { timeoutMs: NaN },
  { input: null },
])(
  'Rejects invalid transport budgets or input before opening IPC: %p',
  async (options) => {
    await withDaemon({}, async (state) => {
      await expect(execute(state, options)).rejects.toThrow(
        'Invalid Docker attachment input',
      );
      expect(state.requests).toEqual([]);
    });
  },
);

test('A malformed output frame aborts a sibling handshake without waiting for the operation deadline', async () => {
  await withDaemon({ hold: 'stdin-handshake' }, async (state) => {
    const pending = execute(state);
    const rejected = expect(pending).rejects.toThrow(
      'Local Docker attachment failed',
    );
    await state.stage('stdin-attach');
    state.output.write(frame(3, 'unexpected'));
    // The deadline sentinel only observes a hung sibling; it never cancels it.
    let timer;
    try {
      await Promise.race([
        rejected,
        new Promise((_, reject) => {
          timer = setTimeout(
            () => reject(new Error('Sibling handshake was not aborted')),
            500,
          );
        }),
      ]);
    } finally {
      clearTimeout(timer);
    }
    expect(state.events).toEqual(['output-attach', 'stdin-attach']);
    expect(state.input).toEqual([]);
  });
});

test('Output EOF does not confirm completion until wait returns the independent exit code', async () => {
  await withDaemon(
    {
      hold: 'wait',
      afterInput(state) {
        state.mark('output-end');
        state.output.end(frame(1, 'captured'));
      },
    },
    async (state) => {
      let settled = false;
      const timings = [];
      const pending = execute(state, {
        observeTiming(event) {
          timings.push(event);
          if (event.phase === 'streams') state.mark('streams-observed');
        },
      }).finally(() => {
        settled = true;
      });
      void pending.catch(() => {});
      await within(
        Promise.all([state.stage('wait'), state.stage('streams-observed')]),
        'Output EOF and wait were not observed',
      );
      expect(settled).toBe(false);
      expect(timings.find((event) => event.phase === 'streams')).toMatchObject({
        completed: true,
      });
      expect(timings.some((event) => event.phase === 'wait')).toBe(false);
      state.replyWait({ StatusCode: 7 });
      await expect(pending).resolves.toEqual({
        stdout: 'captured',
        stderr: '',
        exitCode: 7,
      });
      expectSuccessfulTiming(timings);
      expect(state.events.filter((event) => event === 'wait')).toHaveLength(1);
    },
  );
});

test('Wait is requested before output EOF and an early acknowledgement still waits for the complete tail', async () => {
  await withDaemon(
    { hold: 'wait', outputHead: frame(1, 'head:'), afterInput() {} },
    async (state) => {
      let settled = false;
      const timings = [];
      const pending = execute(state, {
        observeTiming(event) {
          timings.push(event);
          if (event.phase === 'wait') state.mark('wait-observed');
        },
      }).finally(() => {
        settled = true;
      });
      void pending.catch(() => {});
      await within(
        state.stage('wait'),
        'Wait was serialized behind output EOF',
      );
      expect(state.events).not.toContain('output-end');
      expect(settled).toBe(false);
      state.replyWait({ StatusCode: 7 });
      await within(
        state.stage('wait-observed'),
        'Wait acknowledgement was not observed',
      );
      expect(timings.find((event) => event.phase === 'wait')).toMatchObject({
        completed: true,
      });
      expect(timings.some((event) => event.phase === 'streams')).toBe(false);
      expect(settled).toBe(false);
      state.output.write(frame(1, 'tail'));
      await new Promise((resolve) => setImmediate(resolve));
      expect(settled).toBe(false);
      state.mark('output-end');
      state.output.end();
      await expect(pending).resolves.toEqual({
        stdout: 'head:tail',
        stderr: '',
        exitCode: 7,
      });
      expectSuccessfulTiming(timings);
      expect(state.events.indexOf('wait')).toBeLessThan(
        state.events.indexOf('output-end'),
      );
      expect(state.events.filter((event) => event === 'start')).toHaveLength(1);
      expect(
        state.events.filter((event) => event === 'stdin-eof'),
      ).toHaveLength(1);
      expect(state.events.filter((event) => event === 'wait')).toHaveLength(1);
    },
  );
});

test.each([
  ['invalid acknowledgement', { waitStatus: 500 }, 'Docker exit unconfirmed'],
  ['lost response', { dropWait: true }, 'Local Docker request failed'],
])(
  'A wait %s aborts pending output without waiting for its EOF or retrying',
  async (_label, options, failure) => {
    await withDaemon({ ...options, hold: 'stream' }, async (state) => {
      const timings = [];
      const pending = execute(state, {
        observeTiming: (event) => timings.push(event),
      });
      await within(
        expect(pending).rejects.toThrow(failure),
        'Wait failure remained blocked behind output EOF',
      );
      await within(
        state.stage('stdin-eof'),
        'Input EOF was not observed after the wait failure',
      );
      expect(timings.find((event) => event.phase === 'wait')).toMatchObject({
        completed: false,
      });
      expect(timings.find((event) => event.phase === 'streams')).toMatchObject({
        completed: false,
      });
      expect(state.events).not.toContain('output-end');
      expect(state.events.filter((event) => event === 'start')).toHaveLength(1);
      expect(
        state.events.filter((event) => event === 'stdin-eof'),
      ).toHaveLength(1);
      expect(state.events.filter((event) => event === 'wait')).toHaveLength(1);
    });
  },
);

test.each([
  ['non-success HTTP status', { waitStatus: 500 }],
  ['missing status', { waitBody: {} }],
  ['fractional status', { waitBody: { StatusCode: 0.5 } }],
  ['string status', { waitBody: { StatusCode: '0' } }],
  ['null body', { waitBody: null }],
  [
    'daemon error',
    {
      waitBody: {
        StatusCode: 0,
        Error: { Message: 'private daemon diagnostic' },
      },
    },
  ],
  ['malformed error', { waitBody: { StatusCode: 0, Error: {} } }],
])(
  'Rejects wait %s instead of accepting the captured result',
  async (_label, options) => {
    await withDaemon(options, async (state) => {
      await expect(execute(state)).rejects.toThrow('Docker exit unconfirmed');
      expect(state.events.filter((event) => event === 'start')).toHaveLength(1);
      expect(state.events.filter((event) => event === 'wait')).toHaveLength(1);
    });
  },
);

test.each([null, { Message: '' }])(
  'Accepts an empty wait error representation: %p',
  async (error) => {
    await withDaemon(
      { waitBody: { StatusCode: 0, Error: error } },
      async (state) => {
        await expect(execute(state)).resolves.toEqual({
          stdout: 'result',
          stderr: '',
          exitCode: 0,
        });
      },
    );
  },
);

test('A lost wait response never repeats start, input delivery or wait', async () => {
  await withDaemon({ dropWait: true }, async (state) => {
    await expect(execute(state)).rejects.toThrow('Local Docker request failed');
    await within(
      state.stage('stdin-eof'),
      'Input EOF was not observed after the lost wait response',
    );
    expect(state.events.filter((event) => event === 'start')).toHaveLength(1);
    expect(state.events.filter((event) => event === 'stdin-eof')).toHaveLength(
      1,
    );
    expect(state.events.filter((event) => event === 'wait')).toHaveLength(1);
  });
});

test.each(['throw', 'rejected promise'])(
  'An observer %s preserves the attachment result, single delivery and socket cleanup',
  async (kind) => {
    await withDaemon({}, async (state) => {
      const observeTiming = jest.fn(() => {
        if (kind === 'throw') throw new Error('private observer failure');
        return Promise.reject(new Error('private observer failure'));
      });
      await expect(execute(state, { observeTiming })).resolves.toEqual({
        stdout: 'result',
        stderr: '',
        exitCode: 0,
      });
      await new Promise((resolve) => setImmediate(resolve));
      expectSuccessfulTiming(observeTiming.mock.calls.map(([event]) => event));
      expect(state.events.filter((event) => event === 'start')).toHaveLength(1);
      expect(
        state.events.filter((event) => event === 'stdin-eof'),
      ).toHaveLength(1);
      expect(state.events.filter((event) => event === 'wait')).toHaveLength(1);
    });
  },
);

test('An asynchronously rejected observer cannot mask a transport failure or retain attachments', async () => {
  await withDaemon({ dropStart: true }, async (state) => {
    const observeTiming = jest.fn(() =>
      Promise.reject(new Error('private observer failure')),
    );
    await expect(execute(state, { observeTiming })).rejects.toThrow(
      'Local Docker request failed',
    );
    await new Promise((resolve) => setImmediate(resolve));
    expectTiming(
      observeTiming.mock.calls.map(([event]) => event),
      ['attachOutput', 'attachInput', 'start'],
    );
    expect(observeTiming.mock.calls.at(-1)[0].completed).toBe(false);
    expect(state.events).toEqual(['output-attach', 'stdin-attach', 'start']);
    expect(state.input).toEqual([]);
  });
});
