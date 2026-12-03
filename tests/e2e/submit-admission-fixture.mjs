import assert from 'node:assert/strict';
import { access, readFile, rm, writeFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import pg from 'pg';
import { activities, classes } from '../../fixtures/demo/academic.mjs';
import {
  assertSubmitDatabase,
  readSubmitHelpCalls,
} from './submit-persistence-fixture.mjs';

const classrooms = new Map([
  ['CLOSE-BEFORE', classes[1]],
  ['CLOSE-AFTER', classes[2]],
  ['INVALID-INPUT', classes[0]],
]);

function caseScope(caseId) {
  const classroom = classrooms.get(caseId);
  assert.ok(classroom, 'SUBMIT_CASE_UNKNOWN');
  const activity = activities.find(
    (a) => a.classId === classroom.id && a.state === 'PUBLISHED',
  );
  const assignment = activity.exercises[0];
  return {
    caseId,
    organizationId: classroom.organizationId,
    classId: classroom.id,
    activityId: activity.id,
    assignmentId: assignment.id,
    exerciseVersionId: assignment.exerciseVersionId,
    studentId: classroom.studentIds[0],
    teacherId: classroom.teacherId,
  };
}

function gateFiles(counterPath) {
  const dir = dirname(counterPath);
  return {
    hold: join(dir, 'admission.hold'),
    arrived: join(dir, 'admission.arrived'),
  };
}

async function exists(path) {
  try {
    await access(path);
    return true;
  } catch (error) {
    if (error.code === 'ENOENT') return false;
    throw error;
  }
}

// Deadline is only a failure bound. Ordering comes from the two markers, and
// the browser independently reads the committed reservation through PostgreSQL.
async function waitFor(predicate, message) {
  const deadline = Date.now() + 25_000;
  while (Date.now() < deadline) {
    if (await predicate()) return;
    await delay(40);
  }
  throw new Error(message);
}

// Only the TEST composition root installs this interlock. Real admission has
// already committed and returned its pooled connection before this pause.
export function installSubmitAdmissionBarrier(repository, counterPath) {
  const target = caseScope('CLOSE-AFTER');
  const gate = gateFiles(counterPath);
  const admit = repository.admit.bind(repository);
  repository.admit = async function (who, activityId, assignmentId, ...rest) {
    const reservation = await admit(who, activityId, assignmentId, ...rest);
    if (
      reservation.kind === 'reserved' &&
      who.actorId === target.studentId &&
      activityId === target.activityId &&
      assignmentId === target.assignmentId &&
      (await exists(gate.hold))
    ) {
      await writeFile(gate.arrived, reservation.executionId, {
        flag: 'wx',
        mode: 0o600,
      });
      await waitFor(
        async () => !(await exists(gate.hold)),
        'SUBMIT_CASE_CLOSE_TIMEOUT',
      );
    }
    return reservation;
  };
}

export async function createSubmitAdmissionHarness(state, counterPath) {
  await assertSubmitDatabase(state);
  const gate = gateFiles(counterPath);
  const db = new pg.Client({ connectionString: state.migrationUrl });
  await db.connect();
  let current;
  let baseline;

  async function facts() {
    assert.ok(current, 'SUBMIT_CASE_REQUIRED');
    const { organizationId, studentId, activityId, assignmentId } = current;
    const {
      rows: [row],
    } = await db.query(
      `
      WITH reservations AS (
        SELECT id, admitted_at FROM app_private.submission_reservations
        WHERE organization_id=$1 AND student_id=$2 AND activity_id=$3 AND activity_exercise_id=$4
      ), attempts AS (
        SELECT id, submitted_at, technical_result FROM app.attempts
        WHERE organization_id=$1 AND student_id=$2 AND activity_id=$3 AND activity_exercise_id=$4
      ), events AS (
        SELECT e.event_type FROM app_private.attempt_events e JOIN attempts a ON a.id=e.attempt_id
      ), help AS (
        SELECT id FROM app.feedback_requests WHERE organization_id=$1 AND student_id=$2
      )
      SELECT a.state AS "activityState", a.closed_at AS "closedAt", statement_timestamp() AS "observedAt",
        (SELECT count(*)::int FROM reservations) AS reservations,
        (SELECT count(*)::int FROM attempts) AS attempts,
        (SELECT count(*)::int FROM app.operation_keys WHERE organization_id=$1 AND actor_id=$2 AND operation='practice.submit') AS "operationKeys",
        (SELECT count(*)::int FROM app_private.attempt_results r JOIN attempts t ON t.id=r.attempt_id) AS "privateResults",
        (SELECT count(*)::int FROM events WHERE event_type='ATTEMPT_SUBMITTED') AS "submittedEvents",
        (SELECT count(*)::int FROM events WHERE event_type='EXECUTION_COMPLETED') AS "completedEvents",
        (SELECT count(*)::int FROM help) AS "helpRequests",
        (SELECT count(*)::int FROM app_private.help_calls c JOIN help h ON h.id=c.request_id) AS "helpDispatches",
        (SELECT id FROM reservations ORDER BY admitted_at LIMIT 1) AS "executionId",
        (SELECT admitted_at FROM reservations ORDER BY admitted_at LIMIT 1) AS "admittedAt",
        (SELECT id FROM attempts ORDER BY submitted_at LIMIT 1) AS "attemptId",
        (SELECT submitted_at FROM attempts ORDER BY submitted_at LIMIT 1) AS "submittedAt",
        (SELECT technical_result->>'diagnosisCode' FROM attempts ORDER BY submitted_at LIMIT 1) AS "diagnosisCode"
      FROM app.activities a WHERE a.organization_id=$1 AND a.id=$3
    `,
      [organizationId, studentId, activityId, assignmentId],
    );
    assert.ok(row, 'SUBMIT_CASE_ACTIVITY_MISSING');
    const calls = await readSubmitHelpCalls(counterPath);
    return {
      caseId: current.caseId,
      ...row,
      closedAt: row.closedAt?.toISOString() ?? null,
      admittedAt: row.admittedAt?.toISOString() ?? null,
      submittedAt: row.submittedAt?.toISOString() ?? null,
      observedAt: row.observedAt.toISOString(),
      providerCalls: Object.fromEntries(
        Object.entries(calls).map(([key, value]) => [
          key,
          value - baseline[key],
        ]),
      ),
    };
  }

  async function begin(caseId) {
    assert.ok(!current, 'SUBMIT_CASE_ALREADY_ACTIVE');
    current = caseScope(caseId);
    baseline = await readSubmitHelpCalls(counterPath);
    const snapshot = await facts();
    assert.ok(
      snapshot.activityState === 'PUBLISHED' &&
        snapshot.reservations === 0 &&
        snapshot.operationKeys === 0 &&
        snapshot.attempts === 0 &&
        snapshot.helpRequests === 0,
      'SUBMIT_CASE_REQUIRES_FRESH_ACTIVITY',
    );
    const {
      rows: [emails],
    } = await db.query(
      `
      SELECT s.email_normalized AS "studentEmail", t.email_normalized AS "teacherEmail"
      FROM app.profiles s, app.profiles t WHERE s.id=$1 AND t.id=$2
    `,
      [current.studentId, current.teacherId],
    );
    assert.ok(emails, 'SUBMIT_CASE_ACTORS_MISSING');
    if (caseId === 'CLOSE-AFTER')
      await writeFile(gate.hold, '', { flag: 'wx', mode: 0o600 });
    return { ...current, ...emails };
  }

  async function waitAdmitted() {
    assert.equal(current?.caseId, 'CLOSE-AFTER');
    // The marker may briefly be empty while the other process writes its ID.
    await waitFor(
      async () =>
        (await exists(gate.arrived)) &&
        (await readFile(gate.arrived, 'utf8')).length === 36,
      'SUBMIT_CASE_ADMISSION_TIMEOUT',
    );
    const snapshot = await facts();
    assert.equal(snapshot.executionId, await readFile(gate.arrived, 'utf8'));
    assert.ok(
      snapshot.reservations === 1 &&
        snapshot.attempts === 0 &&
        snapshot.operationKeys === 1 &&
        snapshot.activityState === 'PUBLISHED' &&
        snapshot.admittedAt,
      'SUBMIT_CASE_EXPECTED_ADMISSION',
    );
    return {
      executionId: snapshot.executionId,
      admittedAt: snapshot.admittedAt,
    };
  }

  async function release() {
    assert.equal(current?.caseId, 'CLOSE-AFTER');
    const snapshot = await facts();
    assert.ok(
      snapshot.activityState === 'CLOSED' &&
        snapshot.closedAt &&
        snapshot.attempts === 0 &&
        snapshot.admittedAt &&
        snapshot.admittedAt <= snapshot.closedAt,
      'SUBMIT_CASE_EXPECTED_CLOSE',
    );
    await rm(gate.hold);
    return null;
  }

  async function end() {
    if (current?.caseId === 'CLOSE-AFTER') {
      await rm(gate.hold, { force: true });
      await rm(gate.arrived, { force: true });
    }
    current = undefined;
    return null;
  }
  return {
    tasks: {
      'admission:begin': begin,
      'admission:wait-admitted': waitAdmitted,
      'admission:release': release,
      'admission:facts': facts,
      'admission:end': end,
    },
    async close() {
      try {
        await end();
      } finally {
        await db.end();
      }
    },
  };
}
