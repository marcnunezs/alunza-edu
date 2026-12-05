import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { setTimeout as delay } from 'node:timers/promises';
import { createClient } from '@supabase/supabase-js';
import * as c from '@alunza/contracts';
import pg from 'pg';
import {
  activities,
  classes,
  exercises,
  additionalStudents,
} from '../fixtures/demo/academic.mjs';
import { materials } from '../fixtures/demo/materials.mjs';
import { createDemoRequester } from './local-demo-check.mjs';
import { EvaluationJournal, sha256 } from './evaluation-client.mjs';
import {
  assertRuntimeTarget,
  localReproductionTarget as target,
  localReproductionWorkspaceDirectory,
} from './local-target.mjs';
import { root } from './local.mjs';

async function waitFor(read, done) {
  const expires = Date.now() + 90_000;
  do {
    const value = await read();
    if (done(value)) return value;
    await delay(300);
  } while (Date.now() < expires);
  throw new Error('PRINCIPAL_AI_CHECK_TIMED_OUT');
}

// Save intent before the POST; a lost response is retried using the same key.
async function once(journal, label, payload, post) {
  const op = await journal.intent(label, payload);
  if (!op.result) {
    op.result = await post(op.key);
    await journal.save();
  }
  return op.result;
}

async function verifyReceipts(db, grant, ownerKind, ownerId, phases) {
  const { rows } = await db.query(
    `select phase, state, outcome, provider, observed_cost, reserved_cost,
      observed_model, configuration->>'model' expected_model, principal_allocation_id
    from app_private.ai_call_receipts where owner_kind=$1 and owner_id=$2 order by phase,dispatched_at`,
    [ownerKind, ownerId],
  );
  assert.deepEqual(
    rows.map((r) => r.phase),
    phases,
    'PRINCIPAL_AI_CHECK_RECEIPT_PHASES',
  );
  for (const r of rows) {
    assert.ok(
      r.provider === 'AZURE' &&
        r.principal_allocation_id === grant.allocation_id &&
        r.state === 'COMPLETED' &&
        r.outcome === 'RESPONSE' &&
        r.observed_model === r.expected_model &&
        r.observed_cost !== null &&
        Number(r.reserved_cost) >= Number(r.observed_cost),
      'PRINCIPAL_AI_CHECK_RECEIPT_UNSETTLED',
    );
  }
  return rows.map((r) => ({
    phase: r.phase,
    model: r.observed_model,
    observedMicroUsd: Number(r.observed_cost),
  }));
}

async function indexMaterials({ db, grant, request, journal }) {
  const docs = [];
  assert.equal(
    grant.manifest.materials.length,
    materials.length,
    'PRINCIPAL_AI_CHECK_CORPUS_SIZE',
  );
  for (const fixture of materials) {
    const digest = sha256(await readFile(fixture.filePath));
    const scope = grant.manifest.materials.find(
      (m) => m.sha256 === digest && m.classId === fixture.classId,
    );
    assert.ok(scope, 'PRINCIPAL_AI_CHECK_SOURCE_SCOPE');
    const source = (
      await request(scope.actorId, `/sources/${scope.sourceId}`, {
        schema: c.materialSourceResponseSchema,
      })
    ).data;
    assert.ok(
      source.classId === scope.classId &&
        source.organizationId === scope.organizationId &&
        source.activityId === null &&
        source.visible &&
        source.state === 'ACTIVE' &&
        source.ownerId ===
          classes.find((item) => item.id === scope.classId)?.teacherId &&
        source.title === fixture.title &&
        source.activeVersion?.id === scope.sourceVersionId &&
        source.activeVersion.fileName === fixture.fileName &&
        source.activeVersion.sha256 === digest,
      'PRINCIPAL_AI_CHECK_SOURCE_CHANGED',
    );
    docs.push({ fixture, scope, source });
  }
  const result = [];
  for (const { fixture, scope, source } of docs) {
    const readActive = async () =>
      (
        await db.query(
          `select g.id, j.id job_id, g.configuration_id, g.embedding_model, g.embedding_dimension, g.index_status
      from app.source_versions v join app.sources s on s.current_version_id=v.id and s.id=v.source_id
      join app.source_index_generations g on g.id=v.current_generation_id join app.material_jobs j on j.generation_id=g.id
      where v.id=$1 and s.id=$2 and s.visibility='VISIBLE' and s.archived_at is null`,
          [scope.sourceVersionId, scope.sourceId],
        )
      ).rows[0];
    const profile = grant.manifest.profiles.EMBEDDING;
    const matches = (row) =>
      row?.configuration_id === profile.id &&
      row.embedding_model === profile.model &&
      row.embedding_dimension === profile.dimensions &&
      row.index_status === 'READY';
    let active = await readActive();
    assert.ok(active, 'PRINCIPAL_AI_CHECK_ACTIVE_GENERATION');
    if (!matches(active)) {
      const body = { versionId: scope.sourceVersionId };
      const job = await once(
        journal,
        `index-${source.id}-${active.id}`,
        body,
        async (key) => {
          const { data } = await request(
            scope.actorId,
            `/sources/${source.id}/reindex`,
            {
              method: 'POST',
              body,
              key,
              revision: source.revision,
              schema: c.materialOperationResponseSchema,
              expected: [202],
            },
          );
          return { id: data.job.id, generationId: data.job.generationId };
        },
      );
      await waitFor(
        async () =>
          (
            await db.query(
              'select lifecycle_status,last_error_code from app.material_jobs where id=$1',
              [job.id],
            )
          ).rows[0],
        (row) => {
          assert.ok(
            row && !['FAILED', 'CANCELLED'].includes(row.lifecycle_status),
            'PRINCIPAL_AI_CHECK_INDEX_FAILED_' +
              (row?.last_error_code ?? 'UNKNOWN'),
          );
          return row.lifecycle_status === 'SUCCEEDED';
        },
      );
      active = await readActive();
      assert.ok(
        matches(active) && active.id === job.generationId,
        'PRINCIPAL_AI_CHECK_GENERATION_NOT_PUBLISHED',
      );
    }
    const receipts = await verifyReceipts(
      db,
      grant,
      'MATERIAL',
      active.job_id,
      ['EMBEDDING'],
    );
    result.push({
      title: fixture.title,
      sourceId: source.id,
      generationId: active.id,
      receipts,
    });
  }
  return { materials: result };
}

async function checkHelp(context) {
  const { grant, journal, request } = context;
  const classroom = classes[0],
    actor = classroom.studentIds[0],
    exercise = exercises[0];
  const activity = activities.find(
    (a) => a.classId === classroom.id && a.state === 'PUBLISHED',
  );
  const assignment = activity.exercises.find(
    (item) => item.exerciseVersionId === exercise.versionId,
  );
  assert.ok(
    grant.manifest.help.some(
      (m) =>
        m.actorId === actor &&
        m.activityId === activity.id &&
        m.exerciseVersionId === exercise.versionId,
    ),
    'PRINCIPAL_AI_CHECK_STUDENT_SCOPE',
  );
  const body = {
    exerciseVersionId: exercise.versionId,
    code: 'module.exports.solve = (a, b) => { a + b; };',
  };
  // The learner-facing contract keeps earlier supported answers. Use a
  // distinct synthetic attempt to observe a new generation/review policy.
  const profiles = grant.manifest.profiles;
  const run =
    'sum-' +
    sha256(
      JSON.stringify([
        profiles.GENERATION.fingerprint,
        profiles.REVIEW.fingerprint,
      ]),
    );
  const attemptId = await once(journal, run + '-attempt', body, async (key) => {
    const { data } = await request(
      actor,
      `/activities/${activity.id}/exercises/${assignment.id}/attempts`,
      {
        method: 'POST',
        key,
        body,
        expected: [201],
        schema: c.attemptResponseSchema,
      },
    );
    assert.equal(
      data.technicalResult.diagnosisCode,
      'RUNTIME_ERROR',
      'PRINCIPAL_AI_CHECK_WRONG_DIAGNOSIS',
    );
    return data.attemptId;
  });
  return verifyAttemptHelp(context, {
    actor,
    classroom,
    exercise,
    activityId: activity.id,
    attemptId,
    diagnosis: 'RUNTIME_ERROR',
    prefix: run,
    kinds: ['FEEDBACK', 'HINT'],
  });
}

async function checkPriorSuccess(context, cachedFixture = false) {
  const { db, grant, journal, request } = context;
  const classroom = classes[0],
    actor = classroom.studentIds[0],
    exercise = exercises[0];
  const scope = { actor, classId: classroom.id, versionId: exercise.versionId };
  const prior = await once(
    journal,
    cachedFixture ? 'cached-fixture-attempt' : 'prior-success-attempt',
    scope,
    async () => {
      const {
        rows: [attempt],
      } = await db.query(
        `select a.id as "attemptId", a.activity_id as "activityId", fixture.id as "fixtureId" from app.attempts a
      join app_private.principal_ai_grant g on g.allocation_id=$4 and a.admitted_at<g.activated_at
      cross join lateral jsonb_array_elements(g.manifest->'help') s
      left join lateral (select f.id from app.feedback_requests r join app.feedbacks f on f.request_id=r.id
        join app_private.ai_call_receipts c on c.help_request_id=r.id and c.phase='GENERATION'
        where r.attempt_id=a.id and r.kind='FEEDBACK' and f.rag_status='SUPPORTED' and f.suppressed_at is null
          and c.configuration->>'model'='test-fixture-only' and c.provider in ('TEST','UNSPECIFIED')
        order by r.requested_at desc limit 1) fixture on true
      where a.student_id=$1 and a.class_id=$2 and a.exercise_version_id=$3
      and s @> jsonb_build_object('actorId',a.student_id,'activityId',a.activity_id,'exerciseVersionId',a.exercise_version_id)
      and s->'codeHashes' ? a.code_hash and a.technical_result->>'diagnosisCode'='SUCCESS'
      and (($5 and fixture.id is not null) or (not $5 and not exists(
        select 1 from app.feedback_requests r join app.feedbacks f on f.request_id=r.id
        where r.attempt_id=a.id and r.kind='FEEDBACK' and f.rag_status='SUPPORTED')))
      order by a.submitted_at desc,a.id limit 1`,
        [
          actor,
          classroom.id,
          exercise.versionId,
          grant.allocation_id,
          cachedFixture,
        ],
      );
      assert.ok(attempt, 'PRINCIPAL_AI_CHECK_NO_ELIGIBLE_PRIOR_SUCCESS');
      return attempt;
    },
  );
  const readFixture = async () =>
    (
      await request(actor, `/feedback/${prior.fixtureId}`, {
        schema: c.helpFeedbackResponseSchema,
      })
    ).data.help;
  const before = cachedFixture ? await readFixture() : null;
  const result = await verifyAttemptHelp(context, {
    actor,
    classroom,
    exercise,
    ...prior,
    diagnosis: 'SUCCESS',
    prefix: cachedFixture ? 'cached-fixture' : 'prior-success',
    kinds: ['FEEDBACK'],
  });
  if (cachedFixture) {
    const countReceipts = async () =>
      (
        await db.query(
          `select count(*)::integer n from app_private.ai_call_receipts c
      join app.feedback_requests r on r.id=c.help_request_id where r.attempt_id=$1`,
          [prior.attemptId],
        )
      ).rows[0].n;
    const count = await countReceipts();
    const [real] = result.help;
    const reused = await once(
      journal,
      'repeat-real-feedback',
      { attemptId: prior.attemptId, feedbackId: real.feedbackId },
      async (key) =>
        (
          await request(
            actor,
            `/attempts/${prior.attemptId}/feedback-requests`,
            {
              method: 'POST',
              key,
              body: { kind: 'FEEDBACK' },
              expected: [202],
              schema: c.helpRequestResponseSchema,
            },
          )
        ).data,
    );
    assert.ok(
      reused.id === real.requestId &&
        reused.feedbackId === real.feedbackId &&
        real.feedbackId !== prior.fixtureId,
      'PRINCIPAL_AI_CHECK_REAL_CACHE',
    );
    assert.equal(
      await countReceipts(),
      count,
      'PRINCIPAL_AI_CHECK_CACHE_NEW_CALLS',
    );
    assert.deepEqual(
      await readFixture(),
      before,
      'PRINCIPAL_AI_CHECK_HISTORY_CHANGED',
    );
    result.previousFixtureId = prior.fixtureId;
    result.repeatAdditionalCalls = 0;
  }
  return result;
}

async function verifyAttemptHelp(
  { db, grant, journal, request },
  {
    actor,
    classroom,
    exercise,
    activityId,
    attemptId,
    diagnosis,
    prefix: attemptPrefix,
    kinds,
  },
) {
  // The history endpoint reports the effective wiring of the running API.
  const { data: history } = await request(
    actor,
    `/attempts/${attemptId}/feedback`,
    {
      schema: c.helpHistoryResponseSchema,
    },
  );
  const results = [];
  for (const kind of kinds) {
    const input = kind === 'HINT' ? { kind, hintLevel: 1 } : { kind };
    const prefix = `${attemptPrefix}-${kind}`;
    const prior = Object.entries(journal.value.operations).find(
      ([label, operation]) =>
        (label === prefix || label.startsWith(prefix + '-')) &&
        history.items.some(
          (item) =>
            item.requestId === operation.result &&
            item.status === 'SUPPORTED' &&
            item.available,
        ),
    );
    // Resume an uncertain POST with its original key. A settled fallback
    // gets a new attempt only when the configured generation profile changes.
    const pending = Object.entries(journal.value.operations).find(
      ([label, op]) =>
        (label === prefix || label.startsWith(prefix + '-')) &&
        !history.items.some((item) => item.requestId === op.result),
    );
    const label =
      prior?.[0] ??
      pending?.[0] ??
      prefix + '-' + grant.manifest.profiles.GENERATION.fingerprint;
    const requestId = await once(
      journal,
      label,
      { attemptId, input },
      async (key) =>
        (
          await request(actor, `/attempts/${attemptId}/feedback-requests`, {
            method: 'POST',
            body: input,
            key,
            expected: [202],
            schema: c.helpRequestResponseSchema,
          })
        ).data.id,
    );
    const job = await waitFor(
      async () =>
        (
          await request(actor, `/feedback-requests/${requestId}`, {
            schema: c.helpRequestResponseSchema,
          })
        ).data,
      (data) => {
        assert.notEqual(data.state, 'FAILED', 'PRINCIPAL_AI_CHECK_HELP_FAILED');
        return Boolean(data.feedbackId);
      },
    );
    const feedback = (
      await request(actor, `/feedback/${job.feedbackId}`, {
        schema: c.helpFeedbackResponseSchema,
      })
    ).data;
    assert.equal(
      feedback.help.status,
      'SUPPORTED',
      'PRINCIPAL_AI_CHECK_' + kind + '_' + feedback.help.status,
    );
    assert.ok(
      feedback.help.diagnosis_code === diagnosis &&
        feedback.requestId === requestId &&
        feedback.attemptId === attemptId,
      'PRINCIPAL_AI_CHECK_FEEDBACK_SCOPE',
    );
    const refs = [];
    for (const ref of feedback.help.source_refs) {
      const scope = grant.manifest.materials.find(
        (m) =>
          m.sourceId === ref.source_id &&
          m.sourceVersionId === ref.source_version_id &&
          m.classId === classroom.id,
      );
      assert.ok(scope, 'PRINCIPAL_AI_CHECK_CITATION_OUT_OF_SCOPE');
      const path = `/feedback/${feedback.id}/sources/${ref.chunk_id}`;
      const { data } = await request(actor, path, {
        schema: c.helpReferenceResponseSchema,
      });
      assert.equal(data.locator, ref.locator, 'PRINCIPAL_AI_CHECK_LOCATOR');
      assert.equal(
        sha256(await request(actor, path + '/content', { binary: true })),
        scope.sha256,
        'PRINCIPAL_AI_CHECK_ORIGINAL',
      );
      const compact = (t) => t.trim().replace(/\s+/gu, ' ').toLowerCase();
      assert.ok(
        !compact(data.text).includes(compact(feedback.help.explanation)),
        'PRINCIPAL_AI_CHECK_SOURCE_ECHO',
      );
      refs.push({ source: data.title, locator: data.locator });
    }
    assert.ok(refs.length, 'PRINCIPAL_AI_CHECK_NO_SOURCE');
    assert.ok(
      kind === 'HINT'
        ? feedback.help.hint.length > 0
        : feedback.help.hint === '',
      'PRINCIPAL_AI_CHECK_KIND',
    );
    const viewed = feedback.viewedAt
      ? feedback
      : (
          await request(actor, `/feedback/${feedback.id}/viewed`, {
            method: 'POST',
            body: { presentationToken: feedback.presentationToken },
            schema: c.helpFeedbackResponseSchema,
          })
        ).data;
    assert.ok(viewed.viewedAt, 'PRINCIPAL_AI_CHECK_VIEW_NOT_RECORDED');
    const receipts = await verifyReceipts(db, grant, 'HELP', requestId, [
      'EMBEDDING',
      'GENERATION',
      'REVIEW',
    ]);
    results.push({
      kind,
      requestId,
      feedbackId: feedback.id,
      explanation: feedback.help.explanation,
      hint: feedback.help.hint,
      refs,
      receipts,
    });
  }
  return {
    exercise: exercise.title,
    activityId,
    attemptId,
    diagnosis,
    help: results,
  };
}

export async function runPrincipalAiCheck(action) {
  assert.ok(
    ['index', 'check', 'check-success', 'check-cached'].includes(action),
    'PRINCIPAL_AI_CHECK_ACTION',
  );
  assert.ok(
    target.projectId.startsWith('alunza-edu-laboratorio-pkg-'),
    'PRINCIPAL_AI_CHECK_WRONG_INSTANCE',
  );
  const directory = join(root, localReproductionWorkspaceDirectory, '.local');
  const state = JSON.parse(
    await readFile(join(directory, 'runtime.json'), 'utf8'),
  );
  assertRuntimeTarget(state, target);
  const marker = JSON.parse(
    await readFile(join(directory, 'principal-ai.json'), 'utf8'),
  );
  const db = new pg.Client({
    connectionString: state.migrationUrl,
    options: '-c default_transaction_read_only=on',
    statement_timeout: 8000,
  });
  await db.connect();
  try {
    const {
      rows: [grant],
    } = await db.query(
      `select g.allocation_id,g.manifest from app_private.principal_ai_grant g
      join app_private.material_embedding_profile p on (p.configuration_id,p.model,p.dimensions)=(
        g.manifest#>>'{profiles,EMBEDDING,id}',g.manifest#>>'{profiles,EMBEDDING,model}',(g.manifest#>>'{profiles,EMBEDDING,dimensions}')::integer)
      where g.allocation_id=$1`,
      [marker.allocationId],
    );
    assert.ok(
      grant &&
        grant.manifest.destinationFingerprint === marker.destinationFingerprint,
      'PRINCIPAL_AI_CHECK_GRANT_MISSING',
    );
    const journalPath = join(
      directory,
      `azure-check-${grant.allocation_id}-${action}.json`,
    );
    const lock = new EvaluationJournal(journalPath, {});
    await lock.lock();
    try {
      const journal = await EvaluationJournal.load(
        journalPath,
        grant.allocation_id,
      );
      const identities = JSON.parse(
        await readFile(join(root, 'fixtures/foundation/identity.json'), 'utf8'),
      ).users;
      const tokens = new Map();
      const actors =
        action === 'index'
          ? grant.manifest.materials.map((m) => m.actorId)
          : [classes[0].studentIds[0]];
      for (const id of new Set(actors)) {
        const account = [...identities, ...additionalStudents].find(
          (p) =>
            p.id === id &&
            p.role === (action === 'index' ? 'ADMIN' : 'STUDENT'),
        );
        assert.ok(account, 'PRINCIPAL_AI_CHECK_DEMO_ROLE');
        const auth = createClient(state.authUrl, state.publishableKey, {
          auth: { persistSession: false, autoRefreshToken: false },
        });
        const login = await auth.auth.signInWithPassword({
          email: account.email,
          password: state.fixturePassword,
        });
        assert.ok(
          login.data.session && !login.error,
          'PRINCIPAL_AI_CHECK_DEMO_LOGIN',
        );
        tokens.set(id, login.data.session.access_token);
      }
      const fetcher = async (url, options) => {
        const response = await fetch(url, options);
        if (new URL(url).pathname.match(/\/attempts\/[^/]+\/feedback$/u))
          assert.equal(
            response.headers.get('X-Alunza-Help-Provider'),
            'AZURE',
            'PRINCIPAL_AI_CHECK_API_PROVIDER',
          );
        return response;
      };
      const context = {
        db,
        grant,
        journal,
        request: createDemoRequester(tokens, false, fetcher, target),
      };
      if (action === 'index') return await indexMaterials(context);
      if (action === 'check-success') return await checkPriorSuccess(context);
      if (action === 'check-cached')
        return await checkPriorSuccess(context, true);
      return await checkHelp(context);
    } finally {
      await lock.close();
    }
  } finally {
    await db.end();
  }
}

if (
  process.argv[1] &&
  pathToFileURL(resolve(process.argv[1])).href === import.meta.url
) {
  try {
    console.log(
      JSON.stringify(await runPrincipalAiCheck(process.argv[2]), null, 2),
    );
  } catch (error) {
    console.error(
      error.demoDiagnostic ?? error.code ?? 'PRINCIPAL_AI_CHECK_FAILED',
      error.message,
    );
    process.exitCode = 1;
  }
}
