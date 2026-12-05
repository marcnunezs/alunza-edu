import { jest } from '@jest/globals';
import { evaluationProviderFingerprint } from '@alunza/ai';
import {
  assertDemoCheckState,
  assertRecoveryCheckState,
  createDemoRequester,
  parseDemoCheckArguments,
  validateDemoSnapshot,
  validateRestoredSnapshot,
  runRestoredDemoCheck,
  inspectDemoBindings,
  savedHelpProviders,
  verifyPersistedDemoExport,
  demoFailureCode,
} from '../../scripts/local-demo-check.mjs';
import { classes, exercises } from '../../fixtures/demo/academic.mjs';
import {
  localReproductionTarget,
  submitVerificationTarget,
} from '../../scripts/local-target.mjs';
import { runDemoWalkthrough } from '../../scripts/demo-walkthrough.mjs';
import { localDemoContext } from '../../scripts/local-workspace.mjs';

const state = {
  projectId: 'alunza-edu-laboratorio-demo',
  authUrl: 'http://127.0.0.1:18421',
  migrationUrl: 'postgresql://unused:unused@127.0.0.1:18422/postgres',
  fixturePassword: 'unused-offline-fixture',
};

test('reports only the providers evidenced for each saved feedback phase', () => {
  const profile = { id: 'old-embedding', model: 'fixture', dimensions: 3 };
  const embedding = {
    phase: 'EMBEDDING',
    provider: 'UNSPECIFIED',
    configuration: {
      ...profile,
      fingerprint: evaluationProviderFingerprint({
        phase: 'EMBEDDING',
        provider: 'TEST',
        profile,
      }),
    },
  };
  const azure = { phase: 'GENERATION', provider: 'AZURE' };
  expect(savedHelpProviders([embedding, azure])).toEqual({
    embeddings: 'TEST',
    generation: 'AZURE',
  });
  expect(
    savedHelpProviders([
      {
        ...embedding,
        configuration: { ...profile, fingerprint: 'unverified' },
      },
      azure,
    ]),
  ).toEqual({
    embeddings: 'UNVERIFIED',
    generation: 'AZURE',
  });
  expect(savedHelpProviders([])).toEqual({
    embeddings: 'UNVERIFIED',
    generation: 'UNVERIFIED',
  });
  expect(
    savedHelpProviders([azure, { ...azure, provider: 'TEST' }]).generation,
  ).toBe('UNVERIFIED');
});

test('smoke requires DEMO identity and complete local destinations', () => {
  expect(() => assertDemoCheckState(state)).not.toThrow();
  for (const changed of [
    { projectId: 'alunza-edu-laboratorio-test' },
    { projectId: 'alunza-edu-laboratorio-verification' },
    { projectId: 'alunza-edu-laboratorio' },
    { authUrl: 'https://example.invalid' },
    {
      migrationUrl: 'postgresql://unused:unused@example.invalid:18422/postgres',
    },
    { migrationUrl: 'postgresql://unused:unused@127.0.0.1:17422/postgres' },
  ])
    expect(() => assertDemoCheckState({ ...state, ...changed })).toThrow();
});

test('the disposable walkthrough rejects a persistent context and is inaccessible from the demo CLI', async () => {
  await expect(
    runDemoWalkthrough(localDemoContext, state, 'unused'),
  ).rejects.toThrow('LOCAL_DEMO_DISPOSABLE_TARGET');
  expect(() => parseDemoCheckArguments(['--profile', 'submit'])).toThrow(
    'LOCAL_DEMO_INVALID_ARGUMENTS',
  );
  expect(() => assertDemoCheckState(state, submitVerificationTarget)).toThrow(
    'LOCAL_DEMO_WRONG_TARGET',
  );
  const request = createDemoRequester(
    new Map([['teacher', 'offline']]),
    true,
    jest.fn(),
    submitVerificationTarget,
  );
  await expect(
    request('teacher', '/signals/unused/review', { method: 'PUT' }),
  ).rejects.toThrow('LOCAL_DEMO_READ_ONLY_MUTATION');
});

test('exact demo container port supports loopback and existing wildcard bindings without claiming a firewall', () => {
  for (const HostIp of ['127.0.0.1', '0.0.0.0', '::1', '::']) {
    const report = inspectDemoBindings({
      running: true,
      ports: { '5432/tcp': [{ HostIp, HostPort: '18422' }] },
    });
    expect(report.container).toBe('supabase_db_alunza-edu-laboratorio-demo');
    expect(report.firewallVerified).toBe(false);
    expect(report.wildcardBinding).toBe(['0.0.0.0', '::'].includes(HostIp));
  }
  for (const binding of [
    { HostIp: '0.0.0.0', HostPort: '17422' },
    { HostIp: '192.0.2.10', HostPort: '18422' },
  ])
    expect(() =>
      inspectDemoBindings({ running: true, ports: { '5432/tcp': [binding] } }),
    ).toThrow('LOCAL_DEMO_DATABASE_PORT_OWNER');
  expect(
    demoFailureCode(
      new Error('LOCAL_DEMO_DATABASE_PORT_OWNER: private details'),
    ),
  ).toBe('LOCAL_DEMO_DATABASE_PORT_OWNER');
});

test('expired exports require the 410 contract and durable audit without creating a new export', async () => {
  const snapshot = {
    exportId: 'a0000000-0000-4000-8000-000000000001',
    exportDigest: 'a'.repeat(64),
    exportExpiresAt: '2026-11-25T12:00:00.000Z',
  };
  const audit = {
    data: {
      items: [
        { entityId: snapshot.exportId, action: 'AUDIT_EXPORT_GENERATED' },
      ],
    },
  };
  const request = jest
    .fn()
    .mockResolvedValueOnce({ error: { code: 'AUDIT_EXPORT_EXPIRED' } })
    .mockResolvedValueOnce(audit);
  expect(
    await verifyPersistedDemoExport(
      request,
      snapshot,
      Date.parse(snapshot.exportExpiresAt),
    ),
  ).toMatchObject({
    state: 'expired-rejection-verified',
    renewed: false,
    durableAudit: true,
  });
  expect(request.mock.calls[0][2].expected).toEqual([410]);
  expect(request.mock.calls.every((call) => call[2].method === undefined)).toBe(
    true,
  );
  request
    .mockReset()
    .mockResolvedValueOnce({
      data: {
        sha256: snapshot.exportDigest,
        expiresAt: snapshot.exportExpiresAt,
      },
    })
    .mockResolvedValueOnce(audit);
  expect(
    await verifyPersistedDemoExport(
      request,
      snapshot,
      Date.parse(snapshot.exportExpiresAt) - 1,
    ),
  ).toMatchObject({ state: 'metadata-verified', renewed: false });
});

test('read-only rejects every domain mutation before any HTTP request', async () => {
  const fetcher = jest.fn();
  const request = createDemoRequester(
    new Map([['student', 'private-test-token']]),
    true,
    fetcher,
  );
  for (const method of ['POST', 'PUT'])
    await expect(
      request('student', '/activities/unused', { method, body: {} }),
    ).rejects.toThrow('LOCAL_DEMO_READ_ONLY_MUTATION');
  await expect(request('student', '//example.invalid')).rejects.toThrow(
    'LOCAL_DEMO_INVALID_ROUTE',
  );
  expect(fetcher).not.toHaveBeenCalled();
  fetcher.mockResolvedValue(
    new Response(JSON.stringify({ data: { ok: true } }), {
      headers: { 'cache-control': 'no-store' },
    }),
  );
  expect(await request('student', '/me')).toEqual({ data: { ok: true } });
  expect(fetcher.mock.calls[0][0]).toBe('http://127.0.0.1:4300/api/v1/me');
});

test('snapshot must retain the canonical class/version and valid domain IDs', () => {
  const snapshot = {
    schemaVersion: 1,
    projectId: state.projectId,
    runId: 'a0000000-0000-4000-8000-000000000001',
    classId: classes[0].id,
    exerciseVersionId: exercises[0].versionId,
  };
  expect(validateDemoSnapshot(snapshot)).toBe(snapshot);
  for (const changed of [
    { projectId: 'alunza-edu-laboratorio-test' },
    { classId: classes[1].id },
    { feedbackId: '../other' },
    { chunkId: 'unsafe' },
    { materials: { one: 'unsafe' } },
  ])
    expect(() => validateDemoSnapshot({ ...snapshot, ...changed })).toThrow();
  expect(parseDemoCheckArguments(['--read-only'])).toEqual({ readOnly: true });
  expect(parseDemoCheckArguments([])).toEqual({ readOnly: false });
  expect(() => parseDemoCheckArguments(['--reset'])).toThrow();
});

test('reproduction binds requests, state and snapshots to its explicit profile', async () => {
  const target = localReproductionTarget;
  for (const flags of [[], ['--read-only']]) {
    expect(
      parseDemoCheckArguments(['--profile', 'reproduction', ...flags]),
    ).toEqual({
      profile: 'reproduction',
      readOnly: flags.length === 1,
    });
  }
  for (const invalid of [
    ['--profile'],
    ['--profile', 'production'],
    ['--profile', 'reproduction', '--reset'],
    ['--profile', 'reproduction', '--read-only', '--read-only'],
  ])
    expect(() => parseDemoCheckArguments(invalid)).toThrow(
      'LOCAL_DEMO_INVALID_ARGUMENTS',
    );
  const reproduction = {
    ...state,
    projectId: target.projectId,
    authUrl: target.authUrl,
    migrationUrl: `postgresql://unused:unused@127.0.0.1:${target.dbPort}/postgres`,
  };
  expect(() => assertDemoCheckState(reproduction, target)).not.toThrow();
  expect(() => assertDemoCheckState(state, target)).toThrow(
    'LOCAL_DEMO_WRONG_TARGET',
  );
  expect(() => assertDemoCheckState(reproduction)).toThrow(
    'LOCAL_DEMO_WRONG_TARGET',
  );
  const snapshot = {
    schemaVersion: 1,
    projectId: target.projectId,
    runId: 'a0000000-0000-4000-8000-000000000001',
    classId: classes[0].id,
    exerciseVersionId: exercises[0].versionId,
  };
  expect(validateDemoSnapshot(snapshot, target)).toBe(snapshot);
  expect(() => validateDemoSnapshot(snapshot)).toThrow(
    'LOCAL_DEMO_SNAPSHOT_TARGET',
  );
  expect(() =>
    validateDemoSnapshot({ ...snapshot, projectId: state.projectId }, target),
  ).toThrow('LOCAL_DEMO_SNAPSHOT_TARGET');
  const observed = {
    running: true,
    ports: {
      '5432/tcp': [{ HostIp: '0.0.0.0', HostPort: String(target.dbPort) }],
    },
  };
  expect(inspectDemoBindings(observed, target)).toMatchObject({
    container: 'supabase_db_' + target.projectId,
    wildcardBinding: true,
  });
  expect(() => inspectDemoBindings(observed)).toThrow(
    'LOCAL_DEMO_DATABASE_PORT_OWNER',
  );
  const fetcher = jest
    .fn()
    .mockResolvedValue(
      new Response('{}', { headers: { 'cache-control': 'no-store' } }),
    );
  const tokens = new Map([['teacher', 'offline']]);
  const write = createDemoRequester(tokens, false, fetcher, target);
  await write('teacher', '/activities', { method: 'POST', body: {} });
  expect(fetcher.mock.calls[0][0]).toBe(target.apiUrl + '/api/v1/activities');
  const read = createDemoRequester(tokens, true, fetcher, target);
  await expect(
    read('teacher', '/activities', { method: 'POST' }),
  ).rejects.toThrow('LOCAL_DEMO_READ_ONLY_MUTATION');
  expect(fetcher).toHaveBeenCalledTimes(1);
});

const restoredState = {
  ...state,
  projectId: 'alunza-recovery-0123456789ab',
  authUrl: 'http://127.0.0.1:20421',
  migrationUrl: 'postgresql://unused:unused@127.0.0.1:20422/postgres',
  publishableKey: 'offline',
};

test('recovery uses its own container, origins and read-only domain methods', async () => {
  const target = assertRecoveryCheckState(restoredState);
  for (const changed of [
    { projectId: state.projectId },
    { projectId: 'alunza-recovery-invalid' },
    { authUrl: state.authUrl },
    { migrationUrl: state.migrationUrl },
    { migrationUrl: restoredState.migrationUrl + '?host=original' },
    {
      migrationUrl: restoredState.migrationUrl.replace(
        '127.0.0.1',
        'example.invalid',
      ),
    },
    { publishableKey: '' },
  ])
    expect(() =>
      assertRecoveryCheckState({ ...restoredState, ...changed }),
    ).toThrow();
  const observed = {
    running: true,
    ports: { '5432/tcp': [{ HostIp: '127.0.0.1', HostPort: '20422' }] },
  };
  expect(inspectDemoBindings(observed, target).container).toBe(
    'supabase_db_' + restoredState.projectId,
  );
  expect(() =>
    inspectDemoBindings(
      {
        running: true,
        ports: { '5432/tcp': [{ HostIp: '0.0.0.0', HostPort: '20422' }] },
      },
      target,
    ),
  ).toThrow('LOCAL_DEMO_RECOVERY_BINDING_NOT_PRIVATE');
  expect(() => inspectDemoBindings(observed)).toThrow();
  const tokens = new Map([['admin', 'fake-token']]);
  const fetcher = jest
    .fn()
    .mockResolvedValue(
      new Response('{}', { headers: { 'cache-control': 'no-store' } }),
    );
  expect(() => createDemoRequester(tokens, false, fetcher, target)).toThrow(
    'LOCAL_DEMO_READ_ONLY_MUTATION',
  );
  expect(() =>
    createDemoRequester(tokens, true, fetcher, {
      ...target,
      apiUrl: 'http://127.0.0.1:4300',
    }),
  ).toThrow();
  const requester = createDemoRequester(tokens, true, fetcher, target);
  await expect(requester('admin', '/me', { method: 'POST' })).rejects.toThrow();
  await requester('admin', '/me');
  expect(fetcher).toHaveBeenCalledTimes(1);
  expect(fetcher.mock.calls[0][0]).toBe('http://127.0.0.1:4330/api/v1/me');
});

test('recovery requires immutable source IDs and four different attempts with their original outcomes', () => {
  const id = (n) => `a0000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
  const digest = 'a'.repeat(64);
  const snapshot = {
    schemaVersion: 1,
    projectId: state.projectId,
    runId: id(1),
    classId: classes[0].id,
    exerciseVersionId: exercises[0].versionId,
    completed: true,
    activityId: id(2),
    assignmentId: id(3),
    feedbackId: id(4),
    chunkId: id(5),
    signalId: id(6),
    exportId: id(7),
    feedbackDigest: digest,
    sourceDigest: digest,
    exportDigest: digest,
    attempts: Object.fromEntries(
      ['failed-1', 'failed-2', 'failed-3', 'success'].map((name, i) => [
        name,
        {
          attemptId: id(8 + i),
          digest,
          diagnosis: i === 3 ? 'SUCCESS' : 'FAILED_TEST',
        },
      ]),
    ),
  };
  expect(validateRestoredSnapshot(Object.freeze(snapshot))).toBe(snapshot);
  for (const changed of [
    { projectId: restoredState.projectId },
    { completed: false },
    { attempts: {} },
    { exportDigest: '' },
    { feedbackId: undefined },
    {
      attempts: {
        ...snapshot.attempts,
        success: snapshot.attempts['failed-1'],
      },
    },
  ])
    expect(() =>
      runRestoredDemoCheck({
        state: restoredState,
        snapshot: { ...snapshot, ...changed },
      }),
    ).toThrow();
});
