import assert from 'node:assert/strict';
import { createHash, randomUUID } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import { pathToFileURL } from 'node:url';
import { createClient } from '@supabase/supabase-js';
import pg from 'pg';
import * as c from '@alunza/contracts';
import { classes, organizationA } from '../fixtures/demo/academic.mjs';
import {
  historyActivity,
  historyCases,
  historyKey,
} from '../fixtures/demo/classroom-history.mjs';
import { recordedSubmissions, rules } from '../fixtures/demo/scenarios.mjs';
import {
  assertDemoCheckState,
  createDemoRequester,
} from './local-demo-check.mjs';
import { applicationUrl, context, readState, root } from './local.mjs';
import {
  localReproductionTarget as target,
  localReproductionWorkspaceDirectory,
} from './local-target.mjs';
import { importRecordedInactivity } from './demo-recorded-inactivity.mjs';

const classroom = classes[0];
const [studentId, inactiveStudentId] = classroom.studentIds;
const teacherId = classroom.teacherId;
const key = (part) => `${historyKey}.${part}`;
const sha = (text) => createHash('sha256').update(text).digest('hex');

async function login(state) {
  const { users } = JSON.parse(
    await readFile(join(root, 'fixtures/foundation/identity.json'), 'utf8'),
  );
  const tokens = new Map();
  let sessionId;
  for (const [role, actor] of [
    ['admin', users[0]],
    ['teacher', users[1]],
    ['student', users[2]],
  ]) {
    const client = createClient(state.authUrl, state.publishableKey, {
      auth: { persistSession: false, autoRefreshToken: false },
    });
    const { data, error } = await client.auth.signInWithPassword({
      email: actor.email,
      password: state.fixturePassword,
    });
    assert.ok(
      !error && data.session && data.user.id === actor.id,
      'DEMO_HISTORY_LOGIN',
    );
    tokens.set(role, data.session.access_token);
    if (role === 'student') {
      const claims = JSON.parse(
        Buffer.from(data.session.access_token.split('.')[1], 'base64url'),
      );
      assert.equal(claims.sub, studentId);
      sessionId = claims.session_id;
      assert.ok(sessionId);
    }
  }
  return { tokens, sessionId };
}

async function effectiveRules(request, readOnly) {
  const path = `/organizations/${organizationA}/signal-rules`;
  const active = (
    await request('admin', path + '/effective', {
      schema: c.signalRuleEffectiveResponseSchema,
    })
  ).data.rules;
  const result = {};
  for (const { type, parameters } of rules) {
    let rule = active.find((entry) => entry.type === type)?.ruleVersion;
    if (!rule) {
      assert.ok(!readOnly, 'DEMO_HISTORY_RULE_MISSING');
      const { data: draft } = await request('admin', path, {
        method: 'POST',
        key: key('rule.' + type),
        expected: [201],
        schema: c.signalRuleVersionResponseSchema,
        body: {
          type,
          parameters,
          schemaVersion: 1,
          algorithmVersion: 'DEC005_V1',
        },
      });
      rule = (
        await request('admin', `/signal-rules/${draft.id}/activate`, {
          method: 'POST',
          key: key('activate.' + type),
          schema: c.signalRuleVersionResponseSchema,
          body: { expectedCurrentVersionId: null },
        })
      ).data;
    }
    assert.deepEqual(
      rule.parameters,
      parameters,
      'DEMO_HISTORY_PRESERVE_EXISTING_RULE',
    );
    result[type] = rule;
  }
  return result;
}

async function resource(db, actor, operation, operationKey) {
  const { rows } = await db.query(
    `select resource_id from app.operation_keys where organization_id=$1 and actor_id=$2
     and operation=$3 and key=$4 and state='COMPLETED'`,
    [organizationA, actor, operation, operationKey],
  );
  return rows[0]?.resource_id;
}

async function getActivity(db, request, readOnly) {
  let activityId = await resource(
    db,
    teacherId,
    'activity.create',
    key('activity'),
  );
  if (!activityId) {
    assert.ok(!readOnly, 'DEMO_HISTORY_ACTIVITY_MISSING');
    activityId = (
      await request('teacher', `/classes/${classroom.id}/activities`, {
        method: 'POST',
        key: key('activity'),
        body: historyActivity,
        schema: c.activityResponseSchema,
        expected: [201],
      })
    ).data.id;
  }
  const path = `/activities/${activityId}`;
  let activity = (
    await request('teacher', path, { schema: c.activityResponseSchema })
  ).data;
  assert.equal(activity.classId, classroom.id);
  assert.equal(activity.title, historyActivity.title);
  assert.deepEqual(
    activity.exercises.map(({ exerciseVersionId, position, required }) => ({
      exerciseVersionId,
      position,
      required,
    })),
    historyActivity.exercises,
  );
  if (activity.state === 'DRAFT') {
    assert.ok(!readOnly, 'DEMO_HISTORY_ACTIVITY_UNPUBLISHED');
    activity = (
      await request('teacher', path + '/publish', {
        method: 'POST',
        key: key('publish'),
        body: {},
        revision: activity.revision,
        schema: c.activityResponseSchema,
      })
    ).data;
  }
  assert.equal(activity.state, 'PUBLISHED');
  return activity;
}

// Only the normalized canonical recordings are imported. They are never
// dispatched to a sandbox. Admissions, attempt
// snapshots, event capture, quota accounting and completion use the domain RPCs.
async function importRecordedAttempt(
  db,
  sessionId,
  activity,
  exercise,
  example,
) {
  assert.ok(historyCases.includes(example));
  const result = recordedSubmissions().find(
    (row) => row.technicalResult.diagnosisCode === example.diagnosis,
  ).technicalResult;
  const operationKey = key(example.key);
  const digest = sha(
    JSON.stringify({
      activityId: activity.id,
      assignmentId: exercise.id,
      exerciseVersionId: exercise.exerciseVersionId,
      code: example.code,
      previousAttemptId: null,
    }),
  );
  await db.query('begin');
  try {
    await db.query(
      "select set_config('app.actor_id',$1,true),set_config('app.session_id',$2,true),set_config('app.organization_id',$3,true)",
      [studentId, sessionId, organizationA],
    );
    const execution = randomUUID();
    const {
      rows: [{ admission }],
    } = await db.query(
      `select app_private.admit_practice_submit($1,$2,$3,$4,$5,$6,$7,null,$8,$9,true,1,4,10) as admission`,
      [
        execution,
        activity.id,
        exercise.id,
        exercise.exerciseVersionId,
        operationKey,
        digest,
        example.code,
        result.runnerVersion,
        randomUUID(),
      ],
    );
    await db.query(
      "select set_config('app.actor_id','',true),set_config('app.session_id','',true),set_config('app.organization_id','',true)",
    );
    assert.ok(
      admission.kind === 'reserved' && admission.leaseToken,
      'DEMO_HISTORY_RECORDING_RESERVATION',
    );
    const hidden =
      result.hiddenChecksPassed === null
        ? []
        : [{ id: 'hidden-1', passed: result.hiddenChecksPassed }];
    await db.query(
      'select app_private.stage_practice_submit_result($1,$2,$3::jsonb,$4::jsonb)',
      [
        execution,
        admission.leaseToken,
        JSON.stringify(result),
        JSON.stringify(hidden),
      ],
    );
    const {
      rows: [confirmed],
    } = await db.query(
      'select app_private.finish_practice_submit($1,$2,true) as payload',
      [execution, admission.leaseToken],
    );
    assert.equal(
      confirmed.payload.technicalResult.diagnosisCode,
      example.diagnosis,
    );
    await db.query('commit');
    return confirmed.payload.attemptId;
  } catch (err) {
    await db.query('rollback');
    throw err;
  }
}

async function ensureAttempts(
  db,
  appDb,
  request,
  sessionId,
  activity,
  readOnly,
) {
  const attempts = [];
  for (const example of historyCases) {
    const exercise = activity.exercises[example.position];
    let id = await resource(db, studentId, 'practice.submit', key(example.key));
    if (!id) {
      assert.ok(!readOnly, 'DEMO_HISTORY_ATTEMPT_MISSING');
      // The preceding three-role walkthrough can have submitted moments ago.
      // Honor its shared one-minute admission window. The rejection rolled
      // back before creating a reservation or a durable attempt.
      const submit = () =>
        importRecordedAttempt(appDb, sessionId, activity, exercise, example);
      try {
        id = await submit();
      } catch (err) {
        if (err.code !== 'P0001' || err.message !== 'RATE_LIMITED') throw err;
        await delay(60_000);
        id = await submit();
      }
    }
    const attempt = (
      await request('student', `/attempts/${id}`, {
        schema: c.attemptResponseSchema,
      })
    ).data;
    assert.equal(attempt.activityId, activity.id);
    assert.equal(attempt.assignmentId, exercise.id);
    assert.equal(attempt.code, example.code);
    assert.equal(attempt.technicalResult.diagnosisCode, example.diagnosis);
    assert.equal(attempt.technicalResult.runnerVersion, 'demo-fixture.v1');
    attempts.push({ id, diagnosis: example.diagnosis });
  }
  return attempts;
}

async function verifyViews(request, activityId, attempts, recordedSignalId) {
  const cls = `/classes/${classroom.id}`;
  const filter = `activityId=${activityId}`;
  const progress = (
    await request('student', `/me/progress?classId=${classroom.id}&${filter}`, {
      schema: c.studentProgressResponseSchema,
    })
  ).data;
  assert.equal(progress.summary.completed, 1);
  assert.equal(progress.summary.required, 2);
  assert.deepEqual(progress.summary.basisAttemptIds, [attempts[0].id]);
  const diagnoses = [...new Set(attempts.map(({ diagnosis }) => diagnosis))];
  assert.deepEqual(
    diagnoses.toSorted(),
    [...c.diagnosisCodeSchema.options].sort(),
  );
  for (const diagnosis of diagnoses) {
    const evidence = (
      await request(
        'teacher',
        `${cls}/dashboard/evidence?${filter}&kind=ATTEMPT&studentId=${studentId}&diagnosisCode=${diagnosis}`,
        { schema: c.dashboardEvidenceResponseSchema },
      )
    ).data;
    const matches = evidence.data.map(({ attempt }) => attempt);
    for (const { id } of attempts.filter(
      (row) => row.diagnosis === diagnosis,
    )) {
      const item = matches.find((entry) => entry.id === id);
      assert.ok(item, 'DEMO_HISTORY_DIAGNOSIS_EVIDENCE');
      assert.equal(
        item.verification,
        diagnosis === 'UNKNOWN' ? 'UNVERIFIABLE' : 'VERIFIED',
      );
    }
  }
  const due = Date.now() + 180_000;
  let signals;
  do {
    const list = (
      await request('teacher', `${cls}/signals?${filter}&state=ALL`, {
        schema: c.dashboardSignalsResponseSchema,
      })
    ).data.data;
    signals = ['INACTIVITY', 'STAGNATION', 'REPEATED_ERROR'].map((type) =>
      list.find(
        (item) =>
          item.type === type &&
          (type === 'INACTIVITY'
            ? item.id === recordedSignalId
            : item.studentId === studentId),
      ),
    );
    if (signals.every(Boolean)) break;
    await delay(750);
  } while (Date.now() < due);
  assert.ok(signals.every(Boolean), 'DEMO_HISTORY_SIGNALS_PENDING');
  for (const { id, type } of signals) {
    const { data } = await request('teacher', `${cls}/signals/${id}`, {
      schema: c.dashboardSignalDetailResponseSchema,
    });
    assert.equal(data.signal.verification, 'VERIFIABLE');
    if (type === 'INACTIVITY') {
      assert.ok(data.evidence.lastAt && data.evidence.observableSince);
    } else {
      assert.ok(data.evidence.attempts.length >= 3);
      assert.ok(
        data.evidence.attempts.every((a) =>
          attempts.some(({ id: aid }) => aid === a.id),
        ),
      );
    }
  }
  return {
    activityId,
    classId: classroom.id,
    completed: 1,
    required: 2,
    diagnoses,
    attempts: attempts.map((a) => a.id),
    signals: signals.map(({ id, type, state }) => ({ id, type, state })),
  };
}

export async function prepareClassroomHistory(args) {
  const readOnly = args[2] === '--read-only';
  assert.deepEqual(
    args,
    ['--profile', 'reproduction', ...(readOnly ? ['--read-only'] : [])],
    'DEMO_HISTORY_PROFILE_REQUIRED',
  );
  const ctx = context(
    join(root, localReproductionWorkspaceDirectory),
    'local-reproduction',
  );
  const state = await readState(ctx);
  assertDemoCheckState(state, target);
  const { tokens, sessionId } = await login(state);
  const request = createDemoRequester(tokens, readOnly, fetch, target);
  const db = new pg.Client({ connectionString: state.migrationUrl });
  const appDb = new pg.Client({
    connectionString: applicationUrl(ctx, state),
  });
  try {
    await db.connect();
    await appDb.connect();
    await db.query('select pg_advisory_lock(hashtextextended($1,0))', [
      historyKey,
    ]);
    const rule = await effectiveRules(request, readOnly);
    const activity = await getActivity(db, request, readOnly);
    const attempts = await ensureAttempts(
      db,
      appDb,
      request,
      sessionId,
      activity,
      readOnly,
    );
    const signalId = await importRecordedInactivity(
      db,
      {
        activityId: activity.id,
        classId: classroom.id,
        organizationId: organizationA,
        studentId: inactiveStudentId,
      },
      rule.INACTIVITY,
      readOnly,
    );
    return await verifyViews(request, activity.id, attempts, signalId);
  } finally {
    await Promise.all([db.end(), appDb.end()]);
  }
}

if (
  process.argv[1] &&
  pathToFileURL(process.argv[1]).href === import.meta.url
) {
  try {
    console.log(
      JSON.stringify(
        await prepareClassroomHistory(process.argv.slice(2)),
        null,
        2,
      ),
    );
  } catch (error) {
    console.error(error.demoDiagnostic ?? error.message);
    process.exitCode = 1;
  }
}
