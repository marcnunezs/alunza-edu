import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { classes } from '../fixtures/demo/academic.mjs';
import { historyKey } from '../fixtures/demo/classroom-history.mjs';
import { evaluateSignalBoundary } from '../apps/api/dist/signals/signal-processing.js';
import {
  signalEvaluationKey,
  signalSemanticKey,
  signalWitnessKey,
} from '../apps/api/dist/signals/signal-identities.js';
import { signalSnapshotSchema } from '../apps/api/dist/signals/signals.schemas.js';

const recording = `${historyKey}.semana-grabada`;

// This is the transcript of a fictitious week, scoped to one demo enrollment.
// Never substitute these sources for the live installation's coverage epochs.
export function recordedWeek(scope, laneId, rule, through) {
  const start =
    new Date(Date.parse(through) - 7 * 86400000).toISOString().slice(0, 19) +
    through.slice(19);
  const coverage = {
    status: 'CONTINUOUS',
    epoch: recording,
    restartReason: 'Semana ficticia grabada',
    sources: ['ACTIVITY_OPEN', 'RUN', 'ATTEMPT', 'HELP'].map((source) => ({
      source,
      since: start,
      through,
      referenceId: `${recording}/${source}`,
    })),
  };
  return {
    schemaVersion: 1,
    lane: { ...scope, laneId, type: 'INACTIVITY', assignmentId: null },
    bootstrapAt: start,
    checkpoint: {
      throughTime: null,
      pendingReconciliationBreak: false,
      throughSubmissionSequence: null,
      boundaryKey: null,
      continuation: null,
    },
    activity: {
      ...scope,
      state: 'PUBLISHED',
      scopeEnabled: true,
      studentActive: true,
      enrollmentActive: true,
      enrolledAt: start,
      publishedAt: start,
      opensAt: null,
      closesAt: null,
      closedAt: null,
    },
    rules: [rule],
    coverage,
    coverageHistory: [{ at: start, coverage }],
    events: [],
    submissions: [],
    availabilityChanges: [],
    reviews: [],
    processedWitnessKeys: [],
  };
}

export async function importRecordedInactivity(db, scope, rule, readOnly) {
  // Identities and the permanent creation receipt delimit the only legal target.
  const classroom = classes[0];
  assert.equal(scope.classId, classroom.id);
  assert.equal(scope.organizationId, classroom.organizationId);
  assert.equal(scope.studentId, classroom.studentIds[1]);
  assert.equal(rule.organizationId, scope.organizationId);
  assert.equal(rule.type, 'INACTIVITY');
  assert.equal(rule.parameters.inactivityDays, 7);
  const ids = [
    scope.classId,
    scope.organizationId,
    scope.studentId,
    scope.activityId,
  ];
  const { rowCount } = await db.query(
    `select 1 from app.operation_keys where
    actor_id=$1 and organization_id=$2 and operation='activity.create' and state='COMPLETED'
    and resource_id=$3 and key=$4`,
    [
      classroom.teacherId,
      scope.organizationId,
      scope.activityId,
      `${historyKey}.activity`,
    ],
  );
  assert.equal(rowCount, 1, 'DEMO_HISTORY_RECORDING_SCOPE');
  const {
    rows: [stored],
  } = await db.query(
    `select e.id from app_private.signal_episodes e join app_private.signal_lanes l on l.id=e.lane_id
     where l.class_id=$1 and l.organization_id=$2 and l.student_id=$3 and l.activity_id=$4 and l.type='INACTIVITY'
     and e.initial_evidence->>'coverageEpoch'=$5`,
    [...ids, recording],
  );
  if (stored) return stored.id;
  assert.ok(!readOnly, 'DEMO_HISTORY_RECORDING_MISSING');
  await db.query('begin');
  try {
    // The local migration account owns the fixture transaction. On standard
    // Supabase postgres has ADMIN, but NOSET, from supabase_admin. Create and
    // revoke only a new self-grant inside this transaction, just as migrations do.
    const {
      rows: [permission],
    } = await db.query(`select
      pg_has_role(current_user,'alunza_identity','SET') as permitted,
      exists(select from pg_auth_members where roleid='alunza_identity'::regrole
        and member=current_user::regrole and grantor=current_user::regrole) as self_grant`);
    if (!permission.permitted) {
      assert.ok(!permission.self_grant, 'DEMO_HISTORY_PRESERVE_ROLE_GRANT');
      await db.query(
        'grant alunza_identity to postgres with set true, inherit false granted by postgres',
      );
    }
    await db.query('set local role alunza_identity');
    await db.query('select app_private.signal_discover_lanes()');
    const {
      rows: [lane],
    } = await db.query(
      `select id from app_private.signal_lanes where
      class_id=$1 and organization_id=$2 and student_id=$3 and activity_id=$4 and type='INACTIVITY' for update`,
      ids,
    );
    assert.ok(lane, 'DEMO_HISTORY_RECORDING_LANE');
    const {
      rows: [{ through }],
    } = await db.query(
      'select app_private.signal_instant(clock_timestamp()) as through',
    );
    const envelope = recordedWeek(scope, lane.id, rule, through);
    const {
      rows: [{ digest }],
    } = await db.query(
      "select app_private.signal_digest($1::jsonb-'checkpoint') as digest",
      [JSON.stringify(envelope)],
    );
    const snapId = randomUUID();
    const snapshot = signalSnapshotSchema.parse({
      ...envelope,
      priorEvaluations: [],
      knownSemanticKeys: [],
      snapshot: {
        id: snapId,
        revision: recording,
        digest,
        observedThrough: through,
        capturedAt: through,
      },
    });
    const boundary = {
      kind: 'INACTIVITY_DUE',
      at: through,
      reference: recording,
    };
    const result = evaluateSignalBoundary(snapshot, boundary);
    assert.equal(result.outcome, 'MATCH');
    assert.equal(result.evidence.elapsedMicroseconds, '604800000000');
    const witness = signalWitnessKey(result);
    // Import historical facts without updating worker leases/checkpoints or
    // acknowledging live changes. Close the recorded accumulation at its cutoff;
    // the real worker remains free to open a new episode on measured evidence.
    await db.query(
      `insert into app_private.signal_snapshots(id,lane_id,lease_token,captured_at,observed_through,revision,digest,clock_vector,input_references)
      values($1,$2,$3,$4,$4,$5,$6,'[]',$7)`,
      [
        snapId,
        lane.id,
        randomUUID(),
        through,
        recording,
        digest,
        JSON.stringify(envelope),
      ],
    );
    const evalId = randomUUID();
    await db.query(
      `insert into app_private.signal_evaluations(id,lane_id,snapshot_id,identity_key,semantic_key,witness_key,boundary,evaluation_time,outcome,result,publication_allowed)
      values($1,$2,$3,$4,$5,$6,$7,$8,'MATCH',$9,true)`,
      [
        evalId,
        lane.id,
        snapId,
        signalEvaluationKey(result, boundary),
        signalSemanticKey(result),
        witness,
        JSON.stringify(boundary),
        through,
        JSON.stringify(result),
      ],
    );
    const episodeId = randomUUID();
    await db.query(
      `insert into app_private.signal_episodes(id,lane_id,rule_version_id,first_witness_key,first_evaluation_id,initial_cause,initial_evidence,qualified_at,stopped_at,stop_reason)
      values($1,$2,$3,$4,$5,$6,$7,$8,$8,'Fin de la semana ficticia grabada')`,
      [
        episodeId,
        lane.id,
        rule.id,
        witness,
        evalId,
        result.cause,
        JSON.stringify(result.evidence),
        through,
      ],
    );
    await db.query(
      `insert into app_private.signal_witnesses(lane_id,witness_key,rule_version_id,first_evaluation_id,episode_id)
      values($1,$2,$3,$4,$5)`,
      [lane.id, witness, rule.id, evalId, episodeId],
    );
    await db.query(
      'insert into app_private.signal_episode_evaluations(episode_id,evaluation_id) values($1,$2)',
      [episodeId, evalId],
    );
    await db.query('select app_private.signal_sync_projections($1)', [lane.id]);
    // Verify the archive can be independently rehydrated, hashed and recomputed.
    const {
      rows: [{ replay }],
    } = await db.query(
      'select app_private.signal_replay_inputs($1) as replay',
      [JSON.stringify({ ...scope, asOf: through })],
    );
    const original = replay.find((row) => row.snapshot.snapshot.id === snapId);
    assert.ok(original);
    assert.deepEqual(
      evaluateSignalBoundary(
        signalSnapshotSchema.parse(original.snapshot),
        boundary,
      ),
      original.evaluations[0].result,
    );
    await db.query('reset role');
    if (!permission.permitted)
      await db.query(
        'revoke alunza_identity from postgres granted by postgres',
      );
    await db.query('commit');
    return episodeId;
  } catch (err) {
    await db.query('rollback');
    throw err;
  }
}
