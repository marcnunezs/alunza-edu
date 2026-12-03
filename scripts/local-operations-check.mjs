import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { mkdir, readFile, unlink, writeFile } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import { createClient } from '@supabase/supabase-js';
import { activities, classes, exercises } from '../fixtures/demo/academic.mjs';
import {
  localSocketPath,
  resolveDockerEndpoint,
} from '../infra/runner/docker-engine.mjs';
import { operationsFaultFile } from '../tests/local-operations-fault.mjs';
import { root, run, seed } from './local.mjs';
import {
  assertRuntimeTarget,
  submitVerificationTarget as target,
} from './local-target.mjs';
import { seedDemoMaterials } from './materials-demo.mjs';
import { readCoverageCandidate } from './quality-coverage.mjs';
import { buildApi, testApi, withTestEnvironment } from './test-environment.mjs';

const result = {
  runId: randomUUID(),
  projectId: target.projectId,
  environment: 'LAB TEST',
  runner: 'Docker',
  generation: 'TEST',
  startedAt: new Date().toISOString(),
};
const directory = join(root, '.local/evidence/imp-08-03', result.runId);
let stage = 'preflight';

async function poll(read, ready, code) {
  const deadline = Date.now() + 90_000;
  do {
    const value = await read();
    if (ready(value)) return value;
    await delay(300);
  } while (Date.now() < deadline);
  throw new Error(code);
}

async function help(request, contracts, attempt) {
  const admitted = await request(
    'student',
    `/attempts/${attempt.attemptId}/feedback-requests`,
    {
      method: 'POST',
      key: randomUUID(),
      body: { kind: 'HINT', hintLevel: 1 },
      expected: [202],
      schema: contracts.helpRequestResponseSchema,
    },
  );
  const { data: job } = await poll(
    () =>
      request('student', `/feedback-requests/${admitted.data.id}`, {
        schema: contracts.helpRequestResponseSchema,
      }),
    ({ data }) => {
      assert.notEqual(data.state, 'FAILED', 'OPERATIONS_HELP_JOB_FAILED');
      return Boolean(data.feedbackId);
    },
    'OPERATIONS_HELP_TIMEOUT',
  );
  const feedback = (
    await request('student', `/feedback/${job.feedbackId}`, {
      schema: contracts.helpFeedbackResponseSchema,
    })
  ).data;
  assert.equal(feedback.attemptId, attempt.attemptId);
  assert.equal(
    feedback.help.diagnosis_code,
    attempt.technicalResult.diagnosisCode,
  );
  if (feedback.presentationToken)
    await request('student', `/feedback/${job.feedbackId}/viewed`, {
      method: 'POST',
      body: { presentationToken: feedback.presentationToken },
      schema: contracts.helpFeedbackResponseSchema,
    });
  return {
    requestId: admitted.requestId,
    jobId: job.id,
    feedbackId: job.feedbackId,
    status: feedback.help.status,
    sources: feedback.help.source_refs.length,
  };
}

async function readGitCandidate() {
  const git = await run('git', ['rev-parse', '--show-toplevel'], {
    allowFailure: true,
  });
  if (git.code !== 0 || resolve(git.stdout.trim()) !== root)
    return { versionSource: 'external runner-candidate manifest required' };
  return readCoverageCandidate();
}

function verifyTrace(snapshot, submission, expectedHelp) {
  assert.equal(snapshot.health.apiLive.httpStatus, 200, 'OPERATIONS_LIVE');
  assert.equal(snapshot.health.apiReady.httpStatus, 200, 'OPERATIONS_READY');
  assert.equal(snapshot.database.status, 'available', 'OPERATIONS_DATABASE');
  const { trace, selectedExecutionContainers } = snapshot.database.observations;
  assert.equal(trace.status, 'observed', 'OPERATIONS_TRACE_MISSING');
  for (const field of ['requestId', 'attemptId', 'executionId', 'diagnosis'])
    assert.equal(
      trace[field],
      submission[field],
      'OPERATIONS_SUBMISSION_TRACE',
    );
  assert.equal(trace.cleanupVerified, true, 'OPERATIONS_CLEANUP');
  assert.equal(
    selectedExecutionContainers.matchingContainers,
    0,
    'OPERATIONS_RUNNER_REMAINS',
  );
  for (const expected of expectedHelp) {
    const job = trace.help.find((entry) => entry.jobId === expected.jobId);
    assert.ok(job, 'OPERATIONS_HELP_TRACE_MISSING');
    assert.equal(job.requestId, expected.requestId, 'OPERATIONS_HELP_REQUEST');
    assert.equal(
      job.feedbackId,
      expected.feedbackId,
      'OPERATIONS_HELP_FEEDBACK',
    );
    assert.equal(job.ragStatus, expected.status, 'OPERATIONS_HELP_STATUS');
    assert.equal(job.state, 'SUCCEEDED', 'OPERATIONS_HELP_STATE');
    const supported = expected.status === 'SUPPORTED';
    const required = supported
      ? { EMBEDDING: 'RESPONSE', GENERATION: 'RESPONSE', REVIEW: 'RESPONSE' }
      : { EMBEDDING: 'RESPONSE', GENERATION: 'ERROR' };
    const receipts = trace.providerReceipts.filter(
      (entry) => entry.jobId === job.jobId,
    );
    assert.equal(
      receipts.length,
      Object.keys(required).length,
      'OPERATIONS_RECEIPT_COUNT',
    );
    for (const [phase, outcome] of Object.entries(required)) {
      const receipt = receipts.find((entry) => entry.phase === phase);
      assert.ok(receipt, 'OPERATIONS_RECEIPT_MISSING');
      assert.equal(receipt.state, 'COMPLETED', 'OPERATIONS_RECEIPT_STATE');
      assert.equal(receipt.outcome, outcome, 'OPERATIONS_RECEIPT_OUTCOME');
    }
    assert.equal(
      trace.citedMaterialJobs.some(
        (item) => item.helpJobId === job.jobId && item.state === 'SUCCEEDED',
      ),
      supported,
      'OPERATIONS_MATERIAL_CORRELATION',
    );
  }
}

async function verify({ ctx, state }, docker) {
  assertRuntimeTarget(state, target);
  const contracts = await import('@alunza/contracts');
  const { createDemoRequester } = await import('./local-demo-check.mjs');
  const { collectLocalOperations } = await import('./local-operations.mjs');
  const flag = operationsFaultFile(target, result.runId);
  const api = testApi(ctx, state, ctx.webPort, {
    ALUNZA_OPERATIONS_RUN_ID: result.runId,
    PRACTICE_RUNNER_ENABLED: 'true',
    MATERIALS_WORKER_ENABLED: 'true',
    HELP_WORKER_ENABLED: 'true',
    INVITATION_WORKER_ENABLED: 'false',
  });
  try {
    stage = 'seed';
    await seed(ctx);
    stage = 'api-start';
    await api.start(ctx.apiUrl + '/health/ready');
    stage = 'corpus';
    const documents = await seedDemoMaterials(ctx, state);
    const { users } = JSON.parse(
      await readFile(join(root, 'fixtures/foundation/identity.json'), 'utf8'),
    );
    const auth = createClient(state.authUrl, state.publishableKey, {
      auth: { persistSession: false, autoRefreshToken: false },
    });
    const tokens = new Map();
    for (const [role, id] of [
      ['teacher', classes[0].teacherId],
      ['student', classes[0].studentIds[0]],
    ]) {
      const login = await auth.auth.signInWithPassword({
        email: users.find((user) => user.id === id).email,
        password: state.fixturePassword,
      });
      assert.ok(!login.error && login.data.session, 'OPERATIONS_LOGIN_FAILED');
      tokens.set(role, login.data.session.access_token);
    }
    const request = createDemoRequester(tokens, false, fetch, target);
    await poll(
      () =>
        request('teacher', `/sources/${documents[0].sourceId}`, {
          schema: contracts.materialSourceResponseSchema,
        }),
      ({ data }) => {
        assert.notEqual(
          data.latestJob?.state,
          'FAILED',
          'OPERATIONS_MATERIAL_FAILED',
        );
        return data.availability === 'READY';
      },
      'OPERATIONS_MATERIAL_TIMEOUT',
    );
    const activity = activities.find(
      (item) => item.classId === classes[0].id && item.state === 'PUBLISHED',
    );
    const assignment = activity.exercises[0];
    const exercise = exercises.find(
      (item) => item.versionId === assignment.exerciseVersionId,
    );
    const path = `/activities/${activity.id}/exercises/${assignment.id}/attempts`;
    const submit = (code, key, expected = [201]) =>
      request('student', path, {
        method: 'POST',
        key,
        body: { code, exerciseVersionId: exercise.versionId },
        expected,
        schema: expected.includes(503)
          ? contracts.errorResponseSchema
          : contracts.attemptResponseSchema,
      });
    const ids = async () =>
      (
        await request('student', path, {
          schema: contracts.attemptListResponseSchema,
        })
      ).data
        .map((item) => item.attemptId)
        .sort();
    const me = await request('student', '/me', {
      schema: contracts.meResponseSchema,
    });
    assert.equal(me.data.id, classes[0].studentIds[0]);
    result.auth = { requestId: me.requestId, authenticated: true };
    stage = 'submit';
    const first = await submit(exercise.incorrectSolution, randomUUID());
    const attempt = first.data;
    assert.equal(attempt.technicalResult.diagnosisCode, 'FAILED_TEST');
    result.initial = {
      requestId: first.requestId,
      attemptId: attempt.attemptId,
      executionId: attempt.executionId,
      diagnosis: attempt.technicalResult.diagnosisCode,
    };
    const collect = () =>
      collectLocalOperations({ target, state, attemptId: attempt.attemptId });
    const reread = async () => {
      const saved = await request('student', `/attempts/${attempt.attemptId}`, {
        schema: contracts.attemptResponseSchema,
      });
      assert.deepEqual(saved.data, attempt, 'OPERATIONS_ATTEMPT_CHANGED');
    };
    stage = 'provider-outage';
    await writeFile(flag, '', { flag: 'wx', mode: 0o600 });
    try {
      result.degradedHelp = await help(request, contracts, attempt);
      assert.equal(result.degradedHelp.status, 'PROVIDER_UNAVAILABLE');
      assert.equal(result.degradedHelp.sources, 0);
      await api.wait(ctx.apiUrl + '/health/ready', 200);
      await api.wait(ctx.apiUrl + '/health/live', 200);
      await reread();
      const second = await submit(exercise.referenceSolution, randomUUID());
      assert.equal(second.data.technicalResult.diagnosisCode, 'SUCCESS');
      result.submitDuringProviderOutage = {
        requestId: second.requestId,
        attemptId: second.data.attemptId,
        diagnosis: second.data.technicalResult.diagnosisCode,
      };
      result.providerOutage = await collect();
      verifyTrace(result.providerOutage, result.initial, [result.degradedHelp]);
    } finally {
      await unlink(flag);
    }
    stage = 'provider-recovery';
    const previousIds = await ids();
    assert.equal(previousIds.length, 2);
    result.recoveredHelp = await help(request, contracts, attempt);
    assert.equal(result.recoveredHelp.status, 'SUPPORTED');
    assert.ok(result.recoveredHelp.sources > 0);
    assert.notEqual(result.recoveredHelp.jobId, result.degradedHelp.jobId);
    await reread();
    assert.deepEqual(
      await ids(),
      previousIds,
      'OPERATIONS_HELP_CREATED_ATTEMPT',
    );

    stage = 'database-identity';
    const container = `supabase_db_${target.projectId}`;
    const inspected = await docker([
      'inspect',
      '--format',
      '{{.Id}} {{index .Config.Labels "com.supabase.cli.project"}} {{(index (index .NetworkSettings.Ports "5432/tcp") 0).HostPort}} {{.State.Running}}',
      container,
    ]);
    const [containerId, project, port, running] = inspected.stdout
      .trim()
      .split(' ');
    assert.match(containerId, /^[a-f0-9]{64}$/);
    assert.equal(project, target.projectId);
    assert.equal(port, String(target.dbPort));
    assert.equal(running, 'true');
    stage = 'database-outage';
    const recoveryKey = randomUUID();
    // Even a lost response to docker stop can mean the container was stopped.
    try {
      await docker(['stop', containerId]);
      await api.wait(ctx.apiUrl + '/health/live', 200);
      await api.wait(ctx.apiUrl + '/health/ready', 503);
      const unavailable = await submit(
        exercise.referenceSolution,
        recoveryKey,
        [503],
      );
      assert.equal(unavailable.error.code, 'PERSISTENCE_UNAVAILABLE');
      result.rejectedSubmission = {
        requestId: unavailable.requestId,
        http: 503,
        code: unavailable.error.code,
      };
      result.databaseOutage = await collect();
      assert.equal(
        result.databaseOutage.health.apiLive.httpStatus,
        200,
        'OPERATIONS_LIVE',
      );
      assert.equal(
        result.databaseOutage.health.apiReady.httpStatus,
        503,
        'OPERATIONS_READY_WITHOUT_DB',
      );
      assert.equal(result.databaseOutage.database.status, 'unavailable');
      assert.equal(result.databaseOutage.database.observations, null);
    } finally {
      stage = 'database-restart';
      await docker(['start', containerId]);
      stage = 'api-ready-after-database-restart';
      await api.wait(ctx.apiUrl + '/health/ready', 200, 60_000);
    }
    stage = 'database-recovery';
    await reread();
    const afterOutageIds = await ids();
    assert.deepEqual(
      afterOutageIds,
      previousIds,
      'OPERATIONS_OUTAGE_CREATED_ATTEMPT',
    );
    const accepted = await submit(exercise.referenceSolution, recoveryKey);
    assert.equal(accepted.data.technicalResult.diagnosisCode, 'SUCCESS');
    const replay = await submit(
      exercise.referenceSolution,
      recoveryKey,
      [200, 201],
    );
    assert.deepEqual(replay.data, accepted.data, 'OPERATIONS_REPLAY_CHANGED');
    const finalIds = await ids();
    assert.deepEqual(
      finalIds,
      [...previousIds, accepted.data.attemptId].sort(),
    );
    result.databaseRecovery = {
      requestId: accepted.requestId,
      replayRequestId: replay.requestId,
      attemptId: accepted.data.attemptId,
      executionId: accepted.data.executionId,
      diagnosis: accepted.data.technicalResult.diagnosisCode,
      beforeFailure: previousIds.length,
      afterRecoveryBeforeRetry: afterOutageIds.length,
      afterReplay: finalIds.length,
    };
    result.recovered = await collect();
    verifyTrace(result.recovered, result.initial, [
      result.degradedHelp,
      result.recoveredHelp,
    ]);
  } finally {
    await api.stop();
  }
}

try {
  assert.equal(process.argv.length, 2, 'OPERATIONS_ARGUMENTS_NOT_ALLOWED');
  assert.ok(
    !process.env.ALUNZA_TEST_PROFILE,
    'OPERATIONS_TEST_PROFILE_CONFLICT',
  );
  const endpoint = await resolveDockerEndpoint((args) => run('docker', args));
  localSocketPath(endpoint);
  const docker = (args) =>
    run('docker', ['--host', endpoint, ...args], {
      env: { DOCKER_CONTEXT: '' },
    });
  result.version = await readGitCandidate();
  stage = 'build';
  await buildApi();
  stage = 'prepare-database';
  await withTestEnvironment((runtime) => verify(runtime, docker), [], {
    submitVerification: true,
  });
  stage = 'candidate';
  assert.deepEqual(
    await readGitCandidate(),
    result.version,
    'OPERATIONS_CANDIDATE_CHANGED',
  );
  result.status = 'passed';
} catch (error) {
  result.status = 'failed';
  result.error =
    /^(?:OPERATIONS|LOCAL_DEMO)_[A-Z0-9_]+/.exec(error.message)?.[0] ??
    'OPERATIONS_CHECK_FAILED';
  result.stage = stage;
  process.exitCode = 1;
} finally {
  result.finishedAt = new Date().toISOString();
  await mkdir(directory, { recursive: true });
  await writeFile(
    join(directory, 'health-recovery.json'),
    JSON.stringify(result, null, 2) + '\n',
    { mode: 0o600 },
  );
  console.log(
    JSON.stringify({
      status: result.status,
      stage: result.stage,
      error: result.error,
      report: `.local/evidence/imp-08-03/${result.runId}/health-recovery.json`,
    }),
  );
}
