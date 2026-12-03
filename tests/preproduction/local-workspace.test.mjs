import { describe, expect, jest, test } from '@jest/globals';
import { readFile } from 'node:fs/promises';
import { ensureMaterialsStorage } from '../../scripts/materials-storage.mjs';
import {
  localDemoTarget,
  localVerificationTarget,
  localReproductionTarget,
  testTarget,
  physicalTestTarget,
  targetFor,
  assertLocalTarget,
  assertRuntimeTarget,
} from '../../scripts/local-target.mjs';
import {
  localDemoContext,
  localVerificationContext,
  localReproductionContext,
  localWorkspaceContext,
  buildLocalWorkspaceConfig,
  localWebEnvironment,
  assertWorkspaceExclusive,
  prepareWorkspaceSteps,
  runWorkspaceServices,
  assertRecoverableLocalOwner,
  inspectLocalWorkspace,
  localRuntimeLock,
} from '../../scripts/local-workspace.mjs';
import { applyLocalMigrations } from '../../scripts/local.mjs';

test('a lost local CLI response retries once only after every migration is present', async () => {
  const failure = new Error('migration command failed');
  const command = jest
    .fn()
    .mockRejectedValueOnce(failure)
    .mockResolvedValueOnce(undefined);
  const verified = jest.fn().mockResolvedValue(true);
  await applyLocalMigrations(localReproductionContext, {}, command, verified);
  expect(command.mock.calls).toEqual([
    [localReproductionContext, ['migration', 'up', '--local']],
    [localReproductionContext, ['migration', 'up', '--local']],
  ]);
  expect(verified).toHaveBeenCalledTimes(1);
  command.mockReset().mockRejectedValue(failure);
  verified.mockResolvedValue(false);
  await expect(
    applyLocalMigrations(localReproductionContext, {}, command, verified),
  ).rejects.toBe(failure);
  expect(command).toHaveBeenCalledTimes(1);
  command.mockClear();
  verified.mockResolvedValue(true);
  await expect(
    applyLocalMigrations(localDemoContext, {}, command, verified),
  ).rejects.toBe(failure);
  expect(command).toHaveBeenCalledTimes(2);
});

const state = (target) => ({
  projectId: target.projectId,
  authUrl: target.authUrl,
  migrationUrl: `postgresql://fixture:local@127.0.0.1:${target.dbPort}/postgres`,
  publishableKey: 'sb_publishable_local_fixture_only',
});

describe('persistent local profiles', () => {
  test.each([
    ['demo', localDemoContext, localDemoTarget],
    ['verification', localVerificationContext, localVerificationTarget],
  ])(
    '%s selects a fixed independent identity without changing TEST ports',
    (profile, ctx, target) => {
      expect(localWorkspaceContext(profile)).toBe(ctx);
      expect(targetFor(ctx)).toBe(target);
      expect(ctx.test).toBe(true);
      expect(ctx.apiPort).toBe(testTarget.apiPort);
      expect(ctx.projectId).not.toBe(testTarget.projectId);
      expect(ctx.projectId).not.toBe(physicalTestTarget.projectId);
      expect(() => assertLocalTarget(ctx)).not.toThrow();
      expect(() => assertRuntimeTarget(state(target), target)).not.toThrow();
      expect(() => assertRuntimeTarget(state(testTarget), target)).toThrow();
    },
  );

  test('mixed flags and arbitrary destinations fail before any service action', () => {
    for (const flag of [
      'physicalTest',
      'evaluation',
      'localVerification',
      'localReproduction',
    ])
      expect(() =>
        assertLocalTarget({ ...localDemoContext, [flag]: true }),
      ).toThrow();
    expect(() => localWorkspaceContext('production')).toThrow();
    expect(() =>
      localWebEnvironment(localDemoContext, state(testTarget)),
    ).toThrow();
  });

  test('reproduction uses the DEMO build with a fixed separate database and Auth issuer', async () => {
    const ctx = localWorkspaceContext('reproduction');
    expect(ctx).toBe(localReproductionContext);
    expect(targetFor(ctx)).toBe(localReproductionTarget);
    const env = localWebEnvironment(ctx, state(localReproductionTarget));
    expect(env).toMatchObject({
      ALUNZA_LOCAL_DEMO_BUILD: '1',
      NEXT_PUBLIC_API_BASE_URL: 'http://127.0.0.1:4360',
      NEXT_PUBLIC_SUPABASE_URL: 'http://127.0.0.1:23421',
    });
    expect(env).not.toHaveProperty('ALUNZA_E2E_BUILD');
    await expect(
      ensureMaterialsStorage(ctx, {
        projectId: ctx.projectId,
        authUrl: localDemoTarget.authUrl,
      }),
    ).rejects.toThrow('Destino Storage local inesperado.');
    expect(() => localWebEnvironment(ctx, state(localDemoTarget))).toThrow();
    expect(() =>
      assertLocalTarget({ ...ctx, authPort: localDemoTarget.authPort }),
    ).toThrow();
    const source = await readFile(
      new URL('../../supabase/config.toml', import.meta.url),
      'utf8',
    );
    const config = buildLocalWorkspaceConfig(source, ctx);
    expect(config).toContain(
      `project_id = "${localReproductionTarget.projectId}"`,
    );
    expect(config).toContain('http://127.0.0.1:23421/auth/v1');
    expect(config).toContain('http://127.0.0.1:3360');
  });

  test('reproduction permits a running DEMO only in a separate checkout with free reproduction ports', async () => {
    const command = jest.fn(async () => ({
      stdout: 'supabase_db_' + localDemoTarget.projectId,
    }));
    const dependencies = {
      exists: async () => false,
      run: command,
      portAvailable: async () => true,
    };
    await expect(
      assertWorkspaceExclusive(localReproductionContext, dependencies),
    ).resolves.toBeUndefined();
    await expect(
      assertWorkspaceExclusive(localReproductionContext, {
        ...dependencies,
        portAvailable: async (port) => port !== 23422,
      }),
    ).rejects.toThrow('LOCAL_PORT_OCCUPIED_23422');
    await expect(
      assertWorkspaceExclusive(localReproductionContext, {
        ...dependencies,
        exists: async () => true,
      }),
    ).rejects.toThrow('LOCAL_DEMO_BUILD_SHARED');
  });

  test.each(['db', 'storage'])(
    'an empty reproduction checkout refuses an existing %s volume',
    async (role) => {
      await expect(
        assertWorkspaceExclusive(localReproductionContext, {
          exists: async () => false,
          run: async () => ({
            stdout: `supabase_${role}_${localReproductionTarget.projectId}\n`,
          }),
          portAvailable: async () => true,
        }),
      ).rejects.toThrow('LOCAL_REPRODUCTION_VOLUMES_EXIST');
    },
  );

  test.each([
    ['volume', 'db'],
    ['volume', 'storage'],
    ['container', 'db'],
  ])(
    'DEMO without private runtime refuses an existing %s (%s), even with its config copied',
    async (kind, role) => {
      const command = jest.fn(async (_binary, args) => ({
        stdout: (kind === 'volume' ? args[0] === 'volume' : args.includes('-a'))
          ? `supabase_${role}_${localDemoTarget.projectId}\n`
          : '',
      }));
      await expect(
        assertWorkspaceExclusive(localDemoContext, {
          exists: async (path) => path.startsWith(localDemoContext.projectDir),
          hasDemoRuntime: async () => false,
          portAvailable: async () => true,
          run: command,
        }),
      ).rejects.toThrow('LOCAL_DEMO_RUNTIME_REQUIRED');
    },
  );

  test('an owned DEMO checks running peers without rescanning volumes or stopped containers', async () => {
    const command = jest.fn(async () => ({ stdout: '' }));
    await expect(
      assertWorkspaceExclusive(localDemoContext, {
        exists: async () => false,
        hasDemoRuntime: async () => true,
        portAvailable: async () => true,
        run: command,
      }),
    ).resolves.toBeUndefined();
    expect(command.mock.calls).toEqual([
      ['docker', ['ps', '--format', '{{.Names}}']],
    ]);
  });

  test('copied configuration rewrites identity and Auth callbacks without altering the original', async () => {
    const source = await readFile(
      new URL('../../supabase/config.toml', import.meta.url),
      'utf8',
    );
    const result = buildLocalWorkspaceConfig(source, localDemoContext);
    expect(result).toContain('project_id = "alunza-edu-laboratorio-demo"');
    expect(result).toContain('http://127.0.0.1:18421/auth/v1');
    expect(result).not.toContain('17421');
    expect(source).toContain('project_id = "alunza-edu-laboratorio"');
  });

  test('web configuration has only public values and a separate build selector', () => {
    const demo = localWebEnvironment(localDemoContext, state(localDemoTarget));
    const verification = localWebEnvironment(
      localVerificationContext,
      state(localVerificationTarget),
    );
    expect(demo.ALUNZA_LOCAL_DEMO_BUILD).toBe('1');
    expect(verification.ALUNZA_LOCAL_VERIFICATION_BUILD).toBe('1');
    expect(demo).not.toHaveProperty('ALUNZA_E2E_BUILD');
    expect(
      Object.keys(demo).some((key) => /PASSWORD|SECRET|AI_/.test(key)),
    ).toBe(false);
  });

  test('occupied web port prevents any Docker operation', async () => {
    const command = jest.fn();
    await expect(
      assertWorkspaceExclusive(localDemoContext, {
        portAvailable: async (port) => port !== 3300,
        run: command,
      }),
    ).rejects.toThrow('LOCAL_PORT_OCCUPIED_3300');
    expect(command).not.toHaveBeenCalled();
  });

  test.each([testTarget, physicalTestTarget, localVerificationTarget])(
    'rejects running peer $projectId',
    async (peer) => {
      await expect(
        assertWorkspaceExclusive(localDemoContext, {
          portAvailable: async () => true,
          exists: async () => false,
          hasDemoRuntime: async () => true,
          run: async () => ({ stdout: `supabase_db_${peer.projectId}\n` }),
        }),
      ).rejects.toThrow('LOCAL_PEER_RUNNING');
    },
  );

  test('foreign database listener is rejected when the profile does not own a running database', async () => {
    await expect(
      assertWorkspaceExclusive(localDemoContext, {
        portAvailable: async (port) => port !== 18422,
        exists: async () => false,
        hasDemoRuntime: async () => true,
        run: async () => ({ stdout: '' }),
      }),
    ).rejects.toThrow('LOCAL_PORT_OCCUPIED_18422');
  });
});

describe('persistent lifecycle', () => {
  const owner = {
    projectId: localDemoContext.projectId,
    ownerId: '12345678-1234-1234-1234-123456789abc',
    purpose: 'start',
    pid: 12345,
    createdAt: '2026-11-24T12:00:00Z',
  };
  const session = { ...owner, status: 'READY' };
  function inspect(
    ownerRecord,
    sessionRecord,
    { alive = true, api = true, web = true, profile = 'demo', prepared } = {},
  ) {
    const ctx = localWorkspaceContext(profile);
    const healthy = jest.fn(async (url) => {
      if (url === `${ctx.apiUrl}/health/ready`) return api;
      if (url === `${ctx.webUrl}/acceso`) return web;
      throw new Error('Unexpected health URL');
    });
    return {
      healthy,
      result: inspectLocalWorkspace(profile, {
        read: async (path) => {
          if (path === localRuntimeLock) return ownerRecord;
          if (path.endsWith('session.json')) return sessionRecord;
          if (path.endsWith('prepared.json'))
            return prepared === undefined
              ? { projectId: ctx.projectId, migrations: 'current' }
              : prepared;
          throw new Error('Unexpected status file');
        },
        alive: () => alive,
        healthy,
        fingerprint: async () => 'current',
      }),
    };
  }
  test.each([
    [null, false],
    [{ projectId: owner.projectId, migrations: 'old' }, false],
    [
      { projectId: localVerificationContext.projectId, migrations: 'current' },
      false,
    ],
    [{ projectId: owner.projectId, migrations: 'current' }, true],
  ])(
    'reports current preparation independently of running services',
    async (marker, prepared) => {
      await expect(
        inspect(null, session, { prepared: marker }).result,
      ).resolves.toMatchObject({
        status: 'STOPPED',
        prepared,
      });
    },
  );
  test.each([
    [null, session, 'STOPPED'],
    [null, { ...session, status: 'STARTING' }, 'STOPPED'],
    [null, { ...session, status: 'FAILED' }, 'FAILED'],
    [null, { ...session, status: 'STOPPED' }, 'STOPPED'],
    [null, null, 'NOT_STARTED'],
    [
      { ...owner, projectId: localVerificationContext.projectId },
      session,
      'STOPPED',
    ],
    [
      { ...owner, ownerId: '22345678-1234-1234-1234-123456789abc' },
      session,
      'STARTING',
    ],
  ])(
    'past sessions cannot claim current readiness',
    async (lock, saved, status) => {
      const { healthy, result } = inspect(lock, saved);
      await expect(result).resolves.toMatchObject({
        status,
        ownerAlive: false,
        apiReady: false,
        webReady: false,
      });
      expect(healthy).not.toHaveBeenCalled();
    },
  );
  test.each([
    [true, true, 'READY'],
    [false, true, 'UNHEALTHY'],
    [true, false, 'UNHEALTHY'],
  ])(
    'requires both ready endpoints of the live session',
    async (api, web, status) => {
      await expect(
        inspect(owner, session, { api, web }).result,
      ).resolves.toMatchObject({
        status,
        ownerAlive: true,
        apiReady: api,
        webReady: web,
      });
    },
  );
  test.each([
    ['demo', 'start', false, 'STALE_OWNER'],
    ['verification', 'verification', false, 'STALE_OWNER'],
    ['verification', 'verification', true, 'VERIFYING'],
  ])(
    'reports inactive owners and active verifications independently',
    async (profile, purpose, alive, status) => {
      const lock = {
        ...owner,
        purpose,
        projectId: localWorkspaceContext(profile).projectId,
      };
      const { healthy, result } = inspect(lock, session, { alive, profile });
      await expect(result).resolves.toMatchObject({
        status,
        lockOwnerAlive: alive,
        ownerAlive: false,
      });
      expect(healthy).not.toHaveBeenCalled();
    },
  );
  test('stale lock recovery accepts only a valid inactive owner of this profile', () => {
    expect(() =>
      assertRecoverableLocalOwner(localDemoContext, owner, () => false),
    ).not.toThrow();
    expect(() =>
      assertRecoverableLocalOwner(localDemoContext, owner, () => true),
    ).toThrow('LOCAL_RECOVERY_OWNER_ALIVE');
    for (const mutation of [
      { projectId: testTarget.projectId },
      { pid: -1 },
      { ownerId: '../escape' },
      { purpose: 'unknown' },
      { createdAt: 'invalid' },
    ])
      expect(() =>
        assertRecoverableLocalOwner(
          localDemoContext,
          { ...owner, ...mutation },
          () => false,
        ),
      ).toThrow('LOCAL_RECOVERY_OWNER_INVALID');
    expect(() =>
      assertRecoverableLocalOwner(localDemoContext, 12345, () => false),
    ).toThrow('LOCAL_RECOVERY_OWNER_INVALID');
    expect(() =>
      assertRecoverableLocalOwner(
        localVerificationContext,
        {
          ...owner,
          projectId: localVerificationContext.projectId,
          purpose: 'verification',
        },
        () => false,
      ),
    ).not.toThrow();
    expect(() =>
      assertRecoverableLocalOwner(
        localDemoContext,
        {
          ...owner,
          purpose: 'verification',
        },
        () => false,
      ),
    ).toThrow('LOCAL_RECOVERY_OWNER_INVALID');
  });
  function prepareOperations(alreadySeeded, failBuild = false) {
    const events = [];
    const operations = Object.fromEntries(
      [
        'exclusive',
        'sync',
        'up',
        'migrate',
        'seed',
        'markSeeded',
        'build',
        'markPrepared',
      ].map((name) => [
        name,
        async () => {
          events.push(name);
          if (name === 'build' && failBuild) throw new Error('BUILD_FAILED');
        },
      ]),
    );
    operations.seeded = async () => alreadySeeded;
    return { operations, events };
  }

  test('first preparation seeds once and requires the build before reporting prepared', async () => {
    const { operations, events } = prepareOperations(false);
    const result = await prepareWorkspaceSteps(localDemoContext, operations);
    expect(events).toEqual([
      'exclusive',
      'sync',
      'up',
      'migrate',
      'seed',
      'markSeeded',
      'build',
      'markPrepared',
    ]);
    expect(result.seededNow).toBe(true);
  });

  test('later preparation preserves account and academic state without reseeding', async () => {
    const { operations, events } = prepareOperations(true);
    await prepareWorkspaceSteps(localDemoContext, operations);
    expect(events).toEqual([
      'exclusive',
      'sync',
      'up',
      'migrate',
      'build',
      'markPrepared',
    ]);
  });

  test('a failed build never marks a candidate prepared', async () => {
    const { operations, events } = prepareOperations(false, true);
    await expect(
      prepareWorkspaceSteps(localDemoContext, operations),
    ).rejects.toThrow('BUILD_FAILED');
    expect(events).not.toContain('markPrepared');
  });

  function services({ failApi = false, failWeb = false } = {}) {
    const events = [];
    const api = {
      start: async () => {
        events.push('api:start');
        if (failApi) throw new Error('API_FAILED');
      },
      stop: async () => {
        events.push('api:stop');
      },
    };
    const web = {
      start: async () => {
        events.push('web:start');
        if (failWeb) throw new Error('WEB_FAILED');
      },
      stop: async () => {
        events.push('web:stop');
      },
    };
    return {
      events,
      operations: {
        exclusive: async () => {
          events.push('exclusive');
        },
        up: async () => {
          events.push('up');
        },
        api: () => api,
        web: () => web,
        ready: async () => {
          events.push('ready');
        },
        wait: async () => {
          events.push('wait');
        },
      },
    };
  }

  test('normal start has no migration or seed and stops only its consumers', async () => {
    const { operations, events } = services();
    await runWorkspaceServices(
      localDemoContext,
      state(localDemoTarget),
      operations,
    );
    expect(events).toEqual([
      'exclusive',
      'up',
      'api:start',
      'web:start',
      'ready',
      'wait',
      'web:stop',
      'api:stop',
    ]);
  });

  test('API readiness failure cannot start web and still stops the API', async () => {
    const { operations, events } = services({ failApi: true });
    await expect(
      runWorkspaceServices(
        localDemoContext,
        state(localDemoTarget),
        operations,
      ),
    ).rejects.toThrow('API_FAILED');
    expect(events).toEqual(['exclusive', 'up', 'api:start', 'api:stop']);
  });

  test('web readiness failure stops both owned processes without declaring ready', async () => {
    const { operations, events } = services({ failWeb: true });
    await expect(
      runWorkspaceServices(
        localDemoContext,
        state(localDemoTarget),
        operations,
      ),
    ).rejects.toThrow('WEB_FAILED');
    expect(events).not.toContain('ready');
    expect(events.slice(-2)).toEqual(['web:stop', 'api:stop']);
  });

  test('a startup failure records its stage and timing without child output or exception text', async () => {
    const { operations } = services();
    const api = operations.api();
    api.output = [
      'unstructured private output',
      JSON.stringify({
        event: 'TEST_API_STARTUP',
        entrypoint: 'MATERIALS',
        phase: 'CONFIG_START',
        elapsedMs: 2,
        phaseMs: 1,
        extra: 'private input',
      }),
    ].join('\n');
    operations.api = () => api;
    const web = operations.web();
    web.output = 'private web output';
    web.start = async () => {
      throw new Error('private exception');
    };
    operations.web = () => web;
    operations.failed = jest.fn();
    await expect(
      runWorkspaceServices(
        localDemoContext,
        state(localDemoTarget),
        operations,
      ),
    ).rejects.toThrow('private exception');
    expect(operations.failed).toHaveBeenCalledWith({
      stage: 'web',
      apiStartup: [],
      webStartup: [],
      apiPhases: [
        {
          entrypoint: 'MATERIALS',
          phase: 'CONFIG_START',
          elapsedMs: 2,
          phaseMs: 1,
        },
      ],
    });
  });
});
