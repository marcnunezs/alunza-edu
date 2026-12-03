import assert from 'node:assert/strict';
import { test } from '@jest/globals';
import { localAiPlan, localAiBudgets } from '../../scripts/local-ai-plan.mjs';
import {
  localAiExamples,
  localAiCorrectedCode,
  prepareLocalAiCases,
  cleanLocalAiAttempts,
} from '../../scripts/local-ai-cases.mjs';
import {
  assertEvaluationReady,
  evaluationPlanSchema,
  preparationFingerprint,
} from '../../scripts/evaluation-manifest.mjs';
import { evaluationManifestSchema } from '@alunza/contracts';
import { sha256 } from '../../scripts/evaluation-client.mjs';
import { randomUUID } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import {
  evaluationTarget,
  localAiTarget,
  assertRuntimeTarget,
} from '../../scripts/local-target.mjs';
import { materials } from '../../fixtures/demo/materials.mjs';
import { localCalibrationHoldout } from '../../fixtures/ai/local-calibration-holdout.mjs';
import { classes } from '../../fixtures/demo/academic.mjs';
import { apiEnvironment } from '../../scripts/local.mjs';
import { measureLatencyAttempt } from '../../scripts/evaluation-run.mjs';
import {
  revealAttemptInHistory,
  measuredControlPoint,
} from '../../scripts/evaluation-browser-driver.mjs';
import { runInNewContext } from 'node:vm';

const provider = {
  AI_AZURE_BASE_URL: 'https://fictional.openai.azure.com/openai/v1/',
  AI_AUTH_MODE: 'api-key',
  AI_EMBEDDING_DEPLOYMENT: 'emb',
  AI_GENERATION_DEPLOYMENT: 'chat',
  AI_VERIFICATION_DEPLOYMENT: 'chat',
  AI_EMBEDDING_MODEL: 'text-embedding-3-small',
  AI_EMBEDDING_DIMENSIONS: '1536',
  AI_CONFIGURATION_ID: 'fixture-embedding',
  AI_GENERATION_MODEL: 'gpt-4.1-mini-2025-04-14',
  AI_VERIFICATION_MODEL: 'gpt-4.1-mini-2025-04-14',
  AI_GENERATION_CONFIGURATION_ID: 'fixture-chat',
  AI_GENERATION_TOKENIZER: 'o200k_base',
};
const options = {
  provider,
  rates: {
    checkedAt: '2026-12-02T00:00:00Z',
    microUsdPerMillion: {
      embedding: '20000',
      input: '400000',
      output: '1600000',
    },
  },
  fingerprint: null,
  authorization: null,
  latency: true,
};

test('native history navigation follows available pages before the separately timed help click', async () => {
  const point = { x: 10, y: 20 };
  const first = { first: 'newer', found: false, next: point };
  const pages = [null, first, first, { first: 'older', found: true }];
  const clicks = [];
  await revealAttemptInHistory({
    readPage: async () => pages.shift(),
    nextPage: async (p) => clicks.push(p),
  });
  assert.deepEqual(clicks, [point]);
  await assert.rejects(
    revealAttemptInHistory({
      readPage: async () => ({ first: 'last', found: false, next: null }),
      nextPage: () => assert.fail(),
    }),
    { code: 'BROWSER_ATTEMPT_NOT_VISIBLE' },
  );
});

test('a browser control must stay under the pointer through two paint frames', async () => {
  let y = 15,
    covered = false,
    move = false;
  const control = {
    isConnected: true,
    disabled: false,
    scrollIntoView() {},
    getBoundingClientRect: () => ({ x: 10, y, width: 20, height: 10 }),
    contains: (target) => target === control,
  };
  const page = {
    document: {
      querySelector: () => control,
      elementFromPoint: () => (covered ? {} : control),
    },
    window: {
      requestAnimationFrame: (cb) => {
        if (move) y += 15;
        cb();
      },
    },
  };
  const read = () =>
    runInNewContext(`(${measuredControlPoint.toString()})('button')`, page);
  assert.deepEqual({ ...(await read()) }, { x: 20, y: 20 });
  move = true;
  assert.equal(await read(), null);
  move = false;
  covered = true;
  assert.equal(await read(), null);
});

test('four browser slots follow the actual hint level and keep distinct keys for degraded hints', async () => {
  const statuses = [
    'PROVIDER_UNAVAILABLE',
    'NO_EVIDENCE',
    'SUPPORTED',
    'SUPPORTED',
  ];
  const calls = [];
  const budget = {
    maxCalls: 600,
    maxInputTokens: 1000,
    maxOutputTokens: 1000,
    maxCostMicroUsd: '1000',
  };
  const totals = {
    calls: 3,
    inputTokens: 40,
    outputTokens: 15,
    costMicroUsd: '12',
    unknownCalls: 1,
  };
  const active = {
    state: 'RUNNING',
    expired: false,
    totals,
    globalBudget: budget,
    stages: [{ stage: 'EVALUATION', state: 'RUNNING', budget, totals }],
  };
  let receipts = [{ state: 'DISPATCHED' }];
  const client = {
    help: async (_binding, kind, level, { retrySlot }) => {
      const status = statuses[calls.length % 4];
      calls.push([kind, level, retrySlot]);
      return {
        status,
        diagnosis: 'RUNTIME_ERROR',
        verificationComplete: true,
        browserEvidence: { observation: { observation: 'COMPLETE' } },
      };
    },
    operations: async () => active,
    receipts: async () => receipts,
  };
  const context = {
    client,
    entry: { binding: {}, expectedDiagnosis: 'RUNTIME_ERROR' },
    profile: 'concurrent',
    delivery: true,
    stopped: () => false,
  };
  await measureLatencyAttempt(context);
  assert.deepEqual(calls, [
    ['FEEDBACK', null, undefined],
    ['HINT', 1, undefined],
    ['HINT', 1, 2],
    ['HINT', 2, 3],
  ]);
  calls.length = 0;
  receipts = [{ state: 'UNKNOWN' }];
  await assert.rejects(measureLatencyAttempt(context), {
    code: 'RUN_STOPPED_OR_UNCERTAIN',
  });
  assert.equal(calls.length, 1);
  calls.length = 0;
  receipts = [];
  active.expired = true;
  await assert.rejects(measureLatencyAttempt(context), {
    code: 'RUN_STOPPED_OR_UNCERTAIN',
  });
  calls.length = 0;
  active.expired = false;
  totals.calls = budget.maxCalls;
  await assert.rejects(measureLatencyAttempt(context), {
    code: 'LATENCY_BUDGET_EXHAUSTED',
  });
  assert.equal(calls.length, 1);
});
test('delivery descriptor binds the whole tuple, labels AZURE and reserves every phase within USD 5', () => {
  const plan = localAiPlan(options);
  assert.equal(
    plan.generationRequestPolicyVersion,
    'help-generation-request-4',
  );
  assert.equal(plan.provider, 'AZURE');
  assert.equal(plan.destination.projectId, localAiTarget.projectId);
  assert.deepEqual(plan.budgets.global, {
    maxCalls: 639,
    maxInputTokens: 3658500,
    maxOutputTokens: 522240,
    maxCostMicroUsd: '2149278',
  });
  const { operationsOrigin, ...rest } = plan.destination;
  assert.ok(operationsOrigin.endsWith(':4461'));
  assert.throws(() =>
    evaluationPlanSchema.parse({
      ...plan,
      destination: { ...rest, operationsOrigin: 'http://127.0.0.1:4401' },
    }),
  );
  assert.throws(() =>
    localAiPlan({
      ...options,
      provider: { ...provider, AI_GENERATION_MODEL: 'different-model' },
    }),
  );
  assert.throws(
    () =>
      localAiBudgets(
        {
          ...plan.profiles,
          GENERATION: {
            ...plan.profiles.GENERATION,
            inputMicroUsdPerMillion: '9999999999',
          },
        },
        true,
      ),
    /BUDGET/,
  );
  assert.equal(localAiBudgets(plan.profiles, false).EVALUATION.maxCalls, 0);
});
test('holdout separates topics, statements, groups and relevant document identities', () => {
  const training = localAiExamples.filter((c) => c.split === 'calibration'),
    holdout = localAiExamples.filter((c) => c.split === 'validation');
  const keys = materials.map((d) => d.key);
  assert.equal(keys.length, 6);
  for (const split of [training, holdout]) {
    assert.ok(split.some((c) => c.source === null));
    assert.ok(split.some((c) => keys.includes(c.source)));
    for (const sample of split)
      assert.ok(!sample.source || keys.includes(sample.source));
  }
  for (const item of holdout) {
    assert.ok(
      !training.some(
        (c) =>
          c.classIndex === item.classIndex ||
          c.statement === item.statement ||
          c.group === item.group ||
          (item.source && c.source === item.source),
      ),
    );
  }
});

test.each(['serial', 'concurrent'])(
  'an isolated %s replica reserves and prepares only its 100 clicks',
  async (profile) => {
    const single = localAiPlan({ ...options, latency: profile });
    const other = profile === 'serial' ? 'concurrent' : 'serial';
    assert.equal(single.latency[`${profile}Attempts`], 25);
    assert.equal(single.latency[`${other}Attempts`], 0);
    assert.equal(single.budgets.EVALUATION.maxCalls, 300);
    assert.equal(single.budgets.global.maxCalls, 339);
    assert.equal(single.budgets.global.maxCostMicroUsd, '1098578');
    assert.equal(
      evaluationPlanSchema.safeParse({
        ...single,
        budgets: localAiPlan(options).budgets,
      }).success,
      false,
    );
    const prepared = { materials: [], cases: [] };
    await prepareLocalAiCases({
      prepared,
      students: [...new Set(classes.flatMap((group) => group.studentIds))].map(
        (id) => ({ id }),
      ),
      runId: randomUUID(),
      latency: true,
      profiles: [profile],
      client: { product: async () => [] },
      activity: async () => ({ id: randomUUID() }),
      attempt: async (name, actor, group, scope, data) =>
        prepared.cases.push({
          name,
          profile: data.profile,
          binding: { attemptId: randomUUID(), maxOperations: data.helps ?? 4 },
        }),
    });
    const cases = prepared.cases.filter((entry) => entry.profile === profile);
    assert.equal(cases.length, 25);
    assert.equal(
      cases.reduce((sum, entry) => sum + entry.binding.maxOperations, 0),
      100,
    );
    assert.equal(
      prepared.cases.filter((entry) => entry.profile === other).length,
      0,
    );
  },
);

test('the prospective manifest predeclares five independent calls for every training example and three fresh validation labels', async () => {
  const calibrationProtocol = 'five-per-training-example-1';
  const plan = localAiPlan({ ...options, calibrationProtocol });
  assert.equal(plan.calibrationProtocol, calibrationProtocol);
  assert.equal(plan.budgets.CALIBRATION.maxCalls, 33);
  assert.equal(plan.budgets.global.maxCalls, 663);
  assert.equal(plan.budgets.global.maxCostMicroUsd, '2149518');
  const training = localAiExamples.filter(
    (test) => test.split === 'calibration',
  );
  const documents = await Promise.all(
    materials.map(async (doc) => ({
      ...doc,
      hash: sha256(await readFile(doc.filePath)),
    })),
  );
  const trainingClassIds = training.map((item) => classes[item.classIndex].id);
  const trainingDocuments = documents.filter((doc) =>
    trainingClassIds.includes(doc.classId),
  );
  for (const test of localCalibrationHoldout) {
    const visible = documents.filter(
      (doc) => doc.classId === classes[test.classIndex].id,
    );
    assert.ok(visible.length);
    if (test.source) assert.ok(visible.some((doc) => doc.key === test.source));
    for (const doc of visible) {
      assert.ok(
        !trainingDocuments.some(
          (fit) => fit.key === doc.key || fit.hash === doc.hash,
        ),
        `${test.name}: both splits can read ${doc.fileName}`,
      );
    }
    assert(
      !localAiExamples.some(
        (old) =>
          old.statement === test.statement ||
          old.name === test.name ||
          old.code === test.code,
      ),
    );
    assert(
      !training.some(
        (old) =>
          old.group === test.group ||
          (test.source && old.source === test.source),
      ),
    );
  }
  const prepared = { materials: [], cases: [] };
  await prepareLocalAiCases({
    prepared,
    students: [...new Set(classes.flatMap((group) => group.studentIds))].map(
      (id) => ({ id }),
    ),
    runId: randomUUID(),
    latency: false,
    calibrationProtocol,
    client: { product: async () => [] },
    activity: async () => ({ id: randomUUID() }),
    attempt: async (name, actor, group, scope, data) =>
      prepared.cases.push({
        name,
        binding: { attemptId: randomUUID() },
        scope: scope.id,
        data,
      }),
  });
  for (const test of training) {
    const repetitions = prepared.cases.filter(
      (c) => c.data.calibration?.repetition?.exampleId === test.name,
    );
    assert.deepEqual(
      repetitions.map((c) => c.data.calibration.repetition.index),
      [1, 2, 3, 4, 5],
    );
    assert.equal(new Set(repetitions.map((c) => c.scope)).size, 1);
    assert.equal(new Set(repetitions.map((c) => c.binding.attemptId)).size, 5);
    assert(
      repetitions.every(
        (c) =>
          c.data.calibration.expected ===
          (test.source ? 'SUPPORTED' : 'NO_EVIDENCE'),
      ),
    );
  }
  assert.deepEqual(
    prepared.cases
      .filter((c) => c.data.calibration?.split === 'validation')
      .map((c) => c.name),
    localCalibrationHoldout.map((c) => c.name),
  );
});
test('runtime from the previous LAB-EVAL cannot be mistaken for the delivery database', () => {
  const state = {
    projectId: localAiTarget.projectId,
    authUrl: localAiTarget.authUrl,
    migrationUrl: 'postgresql://localhost:26422/postgres',
  };
  assert.doesNotThrow(() => assertRuntimeTarget(state, localAiTarget));
  assert.throws(() =>
    assertRuntimeTarget(
      { ...state, migrationUrl: 'postgresql://localhost:19422/postgres' },
      localAiTarget,
    ),
  );
  assert.throws(() => assertRuntimeTarget(state, evaluationTarget));
  for (const target of [localAiTarget, evaluationTarget]) {
    const environment = apiEnvironment(target, {
      projectId: target.projectId,
      authUrl: target.authUrl,
      migrationUrl: `postgresql://127.0.0.1:${target.dbPort}/postgres`,
      applicationPassword: 'test-fixture-only',
    });
    assert.equal(
      environment.HELP_WORKER_CONCURRENCY,
      target === localAiTarget ? '4' : undefined,
    );
  }
});

test('reuses an exact synthetic latency attempt only once and creates all other movements', async () => {
  const previous = randomUUID();
  const prepared = { materials: [], cases: [], reuseCleanFrom: previous };
  const students = [
    ...new Set(classes.flatMap((group) => group.studentIds)),
  ].map((id) => ({ id }));
  const group = classes[0],
    example = localAiExamples[0];
  const reusable = {
    previousBindingId: randomUUID(),
    actorId: group.studentIds[0],
    organizationId: group.organizationId,
    classId: group.id,
    activityId: randomUUID(),
    attemptId: randomUUID(),
    codeHash: sha256(example.code),
    diagnosis: example.diagnosis,
    statement: example.statement,
    title: `Evaluación latencia-local-0-${previous.slice(0, 8)}`,
  };
  const mismatched = [
    { statement: 'un ejercicio distinto' },
    { codeHash: '0'.repeat(64) },
    { diagnosis: 'UNKNOWN' },
    { actorId: randomUUID() },
    { organizationId: randomUUID() },
    { classId: randomUUID() },
    { title: 'una actividad distinta' },
  ].map((override) => ({ ...reusable, attemptId: randomUUID(), ...override }));
  await prepareLocalAiCases({
    runId: randomUUID(),
    prepared,
    students,
    latency: true,
    cleanAttempts: [...mismatched, reusable],
    client: { product: async () => [] },
    activity: async () => ({ id: randomUUID() }),
    attempt: async (name, actor, classroom, scope, data) =>
      prepared.cases.push({
        name,
        profile: data.profile,
        binding: {
          attemptId: randomUUID(),
          actorId: actor.id,
          activityId: scope.id,
          classId: classroom.id,
        },
      }),
  });
  const measured = prepared.cases.filter((entry) =>
    ['serial', 'concurrent'].includes(entry.profile),
  );
  assert.equal(measured.length, 50);
  assert.equal(
    new Set(measured.map((entry) => entry.binding.attemptId)).size,
    50,
  );
  assert.deepEqual(
    measured
      .filter((entry) => entry.previousBindingId)
      .map((entry) => entry.binding.attemptId),
    [reusable.attemptId],
  );
  await assert.rejects(
    cleanLocalAiAttempts(
      {
        projectId: 'outside',
        migrationUrl: 'postgresql://127.0.0.1:1/postgres',
      },
      {},
      previous,
    ),
  );
});

test('delivery authorizes one corrected submission against its exact original case and budget', async () => {
  const plan = localAiPlan({
    ...options,
    fingerprint: 'a'.repeat(64),
    authorization: {
      approvedBy: 'Prueba',
      reference: 'fixture',
      expiresAt: new Date(Date.now() + 60000).toISOString(),
    },
  });
  const binding = {
    id: randomUUID(),
    actorId: randomUUID(),
    organizationId: randomUUID(),
    classId: randomUUID(),
    activityId: randomUUID(),
    attemptId: randomUUID(),
    codeHash: sha256(localAiExamples[0].code),
    stage: 'FUNCTIONAL',
    maxOperations: 1,
  };
  const { manifest } = await assertEvaluationReady(
    plan,
    {
      runId: randomUUID(),
      planHash: preparationFingerprint(plan),
      corpusHash: 'b'.repeat(64),
      cases: [{ name: 'functional', binding }],
      materials: [],
    },
    { verifyCandidate: false },
  );
  assert.equal(
    manifest.environmentHash,
    '3d2a3d893192e3cfeabd78ca2f5a2304e000e1e2a90f5fe80814b0de29bedd32',
  );
  assert.deepEqual(manifest.fixtureContinuation, {
    sourceBindingId: binding.id,
    correctedCodeHash: sha256(localAiCorrectedCode),
    maxAttempts: 1,
    maxOperationsPerAttempt: 1,
  });
  for (const override of [
    { cases: [] },
    { environment: 'TEST', provider: 'TEST' },
    {
      fixtureContinuation: { ...manifest.fixtureContinuation, maxAttempts: 2 },
    },
  ])
    assert.equal(
      evaluationManifestSchema.safeParse({ ...manifest, ...override }).success,
      false,
    );
});
