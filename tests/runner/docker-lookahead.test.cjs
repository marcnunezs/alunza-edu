const { randomUUID } = require('node:crypto');

const image = 'sha256:' + 'a'.repeat(64);
const retire = jest.fn();
const sweep = jest.fn();
const launch = jest.fn();
let DockerAdapter;
const platform = Object.getOwnPropertyDescriptor(process, 'platform');

beforeAll(async () => {
  jest.unstable_mockModule('../../infra/runner/desktop-envelope.mjs', () => ({
    openDesktopEnvelope: async () => ({ parent: '/fixture', close: retire }),
  }));
  jest.unstable_mockModule('../../infra/runner/capsule.mjs', () => ({
    cleanupDockerExecution: sweep,
    imageIdentity: async () => image,
    runCapsule: launch,
  }));
  ({ DockerAdapter } =
    await import('../../packages/runner/dist/docker-adapter.js'));
});

beforeEach(() => {
  Object.defineProperty(process, 'platform', { ...platform, value: 'win32' });
  jest.replaceProperty(process, 'env', {
    ...process.env,
    ALUNZA_DESKTOP_ENVELOPE: '1',
    ALUNZA_DOCKER_LOOKAHEAD: '1',
  });
  launch.mockReset();
  sweep.mockReset().mockResolvedValue({ cleanupVerified: true, removed: 0 });
  retire.mockReset().mockResolvedValue(undefined);
});

afterEach(() => {
  Object.defineProperty(process, 'platform', platform);
  jest.restoreAllMocks();
});

function hold() {
  let release;
  const promise = new Promise((resolve) => {
    release = resolve;
  });
  return { promise, release };
}

function firstCase() {
  return {
    executionId: randomUUID(),
    code: 'module.exports.solve=()=>1',
    args: [1],
    budgetMs: 3000,
    outputRemaining: 65536,
  };
}

test('one empty capsule belongs to this attempt and only consumes a later explicit admission', async () => {
  const first = firstCase();
  const observed = [];
  const held = hold(),
    prepared = hold();
  const starting = hold(),
    send = hold();
  launch.mockImplementation(async (source, options) => {
    if (source.readInput) {
      expect(Object.keys(source).sort()).toEqual(['executionId', 'readInput']);
      expect(source.executionId).toBe(first.executionId);
      prepared.release();
      observed.push(await source.readInput());
      options.afterSend?.();
    } else {
      starting.release();
      await send.promise;
      observed.push(source);
      options.afterSend?.();
      await held.promise;
    }
    return { image };
  });
  const adapter = new DockerAdapter({ image });
  const current = adapter.execute(first, undefined, true);
  await starting.promise;
  expect(launch).toHaveBeenCalledTimes(1);
  expect(observed).toEqual([]);
  send.release();
  await prepared.promise;
  expect(observed).toEqual([first]);
  await expect(adapter.execute(first)).rejects.toThrow('active');
  await expect(
    adapter.execute({ ...first, executionId: randomUUID() }),
  ).rejects.toThrow('identity');
  expect(launch).toHaveBeenCalledTimes(2);
  held.release();
  await current;
  const second = {
    ...first,
    args: [2],
    budgetMs: 2001,
    outputRemaining: 65000,
  };
  await adapter.execute(second, undefined, true);
  const third = { ...first, args: [3], budgetMs: 1100, outputRemaining: 63999 };
  await adapter.execute(third);
  expect(observed).toEqual([first, second, third]);
  expect(launch).toHaveBeenCalledTimes(3);
  expect(launch.mock.calls.every(([, opts]) => opts.verifyAttemptOnClose)).toBe(
    true,
  );
  await adapter.close();
  expect(sweep).toHaveBeenCalledWith(first.executionId);
  expect(retire).toHaveBeenCalledTimes(1);
});

test('early failure joins the unused capsule, verifies the complete execution and closes the envelope on uncertain cleanup', async () => {
  const first = firstCase(),
    retiring = hold(),
    removed = hold();
  const used = [];
  launch.mockImplementation(async (source, options) => {
    if (!source.readInput) {
      options.afterSend();
      throw new Error('First capsule unavailable');
    }
    try {
      used.push(await source.readInput());
    } finally {
      retiring.release();
      await removed.promise;
    }
  });
  sweep.mockResolvedValue({ cleanupVerified: false, removed: 0 });
  const adapter = new DockerAdapter({ image });
  await expect(adapter.execute(first, undefined, true)).rejects.toThrow(
    'unavailable',
  );
  const closing = adapter.close();
  await retiring.promise;
  expect(used).toEqual([]);
  expect(sweep).not.toHaveBeenCalled();
  removed.release();
  await expect(closing).rejects.toThrow('cleanup unconfirmed');
  expect(sweep).toHaveBeenCalledWith(first.executionId);
  expect(retire).toHaveBeenCalledTimes(1);
});

test.each([
  'flag-disabled',
  'no-next-case',
  'configured-runtime',
  'no-envelope',
  'other-platform',
])('%s retains sequential cold execution', async (scenario) => {
  if (scenario === 'flag-disabled') process.env.ALUNZA_DOCKER_LOOKAHEAD = '0';
  if (scenario === 'no-envelope') process.env.ALUNZA_DESKTOP_ENVELOPE = '0';
  if (scenario === 'other-platform')
    Object.defineProperty(process, 'platform', { ...platform, value: 'linux' });
  const adapter = new DockerAdapter({
    image,
    ...(scenario === 'configured-runtime' ? { runtime: {} } : {}),
  });
  const input = firstCase();
  launch.mockResolvedValue({ image });
  await adapter.execute(input, undefined, scenario !== 'no-next-case');
  await adapter.close();
  expect(launch.mock.calls.map(([source]) => source)).toEqual([input]);
  expect(sweep).not.toHaveBeenCalled();
});
