import { jest } from '@jest/globals';
import {
  collectLocalOperations,
  parseOperationsArgs,
  publicHelpReceipt,
  recordedHelpPhase,
} from '../../scripts/local-operations.mjs';
import {
  developmentTarget,
  localDemoTarget,
  submitVerificationTarget,
} from '../../scripts/local-target.mjs';

const requestId = 'a0000000-0000-4000-8000-000000000001';
const state = {
  projectId: localDemoTarget.projectId,
  authUrl: localDemoTarget.authUrl,
  migrationUrl:
    'postgresql://unused:private-placeholder@127.0.0.1:18422/postgres',
};

test('phase coverage matches the exact content round even when a different round has a receipt', () => {
  const row = { jobId: requestId, phase: 'GENERATION', state: 'DISPATCHED' };
  expect(recordedHelpPhase({ ...row, receiptKeys: ['GENERATION'] })).toEqual({
    ...row,
    contentRound: 1,
    logicalKey: 'GENERATION',
    hasReceipt: true,
  });
  expect(
    recordedHelpPhase({ ...row, contentRound: 2, receiptKeys: ['GENERATION'] }),
  ).toMatchObject({
    contentRound: 2,
    logicalKey: 'GENERATION:content-retry',
    hasReceipt: false,
  });
  expect(
    recordedHelpPhase({
      ...row,
      contentRound: 1,
      receiptKeys: ['GENERATION:content-retry'],
    }).hasReceipt,
  ).toBe(false);
  expect(
    recordedHelpPhase({
      ...row,
      contentRound: 2,
      receiptKeys: ['GENERATION', 'GENERATION:content-retry'],
    }).hasReceipt,
  ).toBe(true);
  expect(recordedHelpPhase({ ...row, receiptKeys: [] }).hasReceipt).toBe(false);
});

test('receipt projection includes recognized phase keys and never exposes arbitrary ledger keys', () => {
  const row = {
    jobId: requestId,
    phase: 'REVIEW',
    state: 'COMPLETED',
    dispatchAttempt: 1,
  };
  expect(
    publicHelpReceipt({ ...row, logicalKey: 'REVIEW:content-retry' }),
  ).toEqual({
    ...row,
    contentRound: 2,
    logicalKey: 'REVIEW:content-retry',
  });
  expect(publicHelpReceipt({ ...row, logicalKey: 'REVIEW' }).contentRound).toBe(
    1,
  );
  expect(
    publicHelpReceipt({ ...row, logicalKey: 'private custom key' }),
  ).toEqual({ ...row, contentRound: null, logicalKey: null });
  expect(
    publicHelpReceipt({
      ...row,
      phase: 'EMBEDDING',
      logicalKey: 'EMBEDDING:content-retry',
    }).logicalKey,
  ).toBeNull();
});

test('the command accepts only a UUID selector and always uses DEMO', () => {
  expect(parseOperationsArgs([])).toEqual({});
  expect(parseOperationsArgs(['--attempt', requestId])).toEqual({
    attemptId: requestId,
  });
  for (const args of [
    ['--attempt', 'invalid'],
    ['--profile', 'submit'],
    ['--attempt', requestId, 'extra'],
    ['https://example.invalid'],
  ])
    expect(() => parseOperationsArgs(args)).toThrow(
      'LOCAL_OPERATIONS_INVALID_ARGUMENT',
    );
});

test('wrong targets and runtime credentials are rejected before any network operation', async () => {
  const deps = { fetch: jest.fn(), databaseSnapshot: jest.fn() };
  for (const input of [
    { target: developmentTarget, state },
    {
      target: { ...localDemoTarget, apiUrl: 'https://example.invalid' },
      state,
    },
    { target: submitVerificationTarget, state },
    {
      target: localDemoTarget,
      state: {
        ...state,
        migrationUrl: state.migrationUrl + '?host=example.invalid',
      },
    },
    { target: localDemoTarget, state, attemptId: 'not-an-id' },
  ])
    await expect(collectLocalOperations(input, deps)).rejects.toThrow();
  expect(deps.fetch).not.toHaveBeenCalled();
  expect(deps.databaseSnapshot).not.toHaveBeenCalled();
});

test('unavailable database has null observations while independent local probes retain their actual results', async () => {
  const fetcher = jest.fn(async (url, options) => {
    expect(options.redirect).toBe('error');
    expect(options.headers).toBeUndefined();
    if (url.endsWith('/acceso')) throw new Error('private-placeholder');
    const ready = url.endsWith('/ready');
    return new Response('private-placeholder', {
      status: ready ? 503 : 200,
      headers: {
        'x-request-id': requestId,
        'x-release-id': 'private-placeholder',
        'x-irrelevant': 'private-placeholder',
      },
    });
  });
  const result = await collectLocalOperations(
    { target: localDemoTarget, state: null },
    { fetch: fetcher },
  );
  expect(result.database).toEqual({
    status: 'unavailable',
    reason: 'runtime',
    observations: null,
  });
  expect(result.health.web).toMatchObject({
    status: 'unavailable',
    httpStatus: null,
  });
  expect(result.health.apiReady).toMatchObject({
    status: 'unavailable',
    httpStatus: 503,
    requestId,
    release: null,
  });
  expect(result.health.apiLive).toMatchObject({
    status: 'available',
    httpStatus: 200,
    requestId,
    release: null,
  });
  expect(result.health.auth).toMatchObject({
    status: 'available',
    httpStatus: 200,
    requestId: null,
    release: null,
  });
  expect(JSON.stringify(result)).not.toContain('private-placeholder');
  expect(fetcher.mock.calls.map(([url]) => url)).toEqual([
    localDemoTarget.webUrl + '/acceso',
    localDemoTarget.apiUrl + '/health/live',
    localDemoTarget.apiUrl + '/health/ready',
    localDemoTarget.authUrl + '/auth/v1/.well-known/jwks.json',
  ]);
});

test('a response from a different API does not establish readiness or print its headers', async () => {
  const fetcher = async () =>
    new Response(null, {
      headers: {
        'x-request-id': 'foreign-service-token',
        'x-release-id': 'foreign-service-token',
      },
    });
  const noData = {
    status: 'available',
    observations: { trace: { status: 'no-evidence' }, queues: {} },
  };
  const snapshot = jest.fn(async () => noData);
  const result = await collectLocalOperations(
    { target: localDemoTarget, state, attemptId: requestId },
    { fetch: fetcher, databaseSnapshot: snapshot },
  );
  expect(result.health.apiReady).toMatchObject({
    status: 'unavailable',
    httpStatus: 200,
    requestId: null,
    release: null,
  });
  expect(result.database).toEqual(noData);
  expect(snapshot).toHaveBeenCalledWith(localDemoTarget, state, requestId);
  expect(JSON.stringify(result)).not.toMatch(
    /foreign-service-token|private-placeholder/,
  );
});
