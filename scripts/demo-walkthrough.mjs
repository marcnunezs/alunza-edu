import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { join } from 'node:path';
import pg from 'pg';
import * as contracts from '@alunza/contracts';
import {
  classes,
  organizationA,
  teacherA,
  teacherB,
} from '../fixtures/demo/academic.mjs';
import { runDisposableDemoHistory } from './local-demo-check.mjs';
import { root } from './local.mjs';
import {
  assertLocalTarget,
  assertRuntimeTarget,
  submitVerificationTarget,
  submitVerificationWorkspaceDirectory,
} from './local-target.mjs';

async function checkEnrollment(request, classId) {
  const classroom = (
    await request('teacher', `/classes/${classId}`, {
      schema: contracts.classResponseSchema,
    })
  ).data;
  const issued = (
    await request('teacher', `/classes/${classId}/join-codes`, {
      method: 'POST',
      key: randomUUID(),
      revision: classroom.revision,
      body: {},
      expected: [201],
      schema: contracts.joinCodeResponseSchema,
    })
  ).data;
  assert.ok(issued.code, 'LOCAL_DEMO_JOIN_CODE_MISSING');
  for (const path of [
    '/class-enrollments/preview',
    '/class-enrollments',
    '/class-enrollments',
  ]) {
    const result = (
      await request('student', path, {
        method: 'POST',
        key: randomUUID(),
        body: { code: issued.code },
        expected: [200, 201],
        schema: contracts.enrollmentResponseSchema,
      })
    ).data;
    assert.equal(result.classId, classId);
    assert.equal(result.alreadyEnrolled, true);
  }
}

// A class requires one active teacher at all times. The second canonical teacher
// temporarily covers A2 in this disposable fixture. Both changes commit together.
async function changeFixtureAssignment(database, restore) {
  const classroom = classes[1];
  const membership = [organizationA, teacherB];
  const previous = restore ? teacherB : teacherA;
  const next = restore ? teacherA : teacherB;
  await database.query('BEGIN');
  try {
    if (!restore)
      await database.query(
        `INSERT INTO app.organization_memberships(organization_id,user_id,role,state,joined_at)
         VALUES($1,$2,'TEACHER','ACTIVE',now())`,
        membership,
      );
    const changed = await database.query(
      `UPDATE app.classes SET teacher_id=$4
       WHERE id=$1 AND organization_id=$2 AND teacher_id=$3`,
      [classroom.id, organizationA, previous, next],
    );
    assert.equal(changed.rowCount, 1, 'LOCAL_DEMO_CLASS_ASSIGNMENT_CHANGED');
    if (restore) {
      const removed = await database.query(
        `DELETE FROM app.organization_memberships WHERE organization_id=$1 AND user_id=$2 AND role='TEACHER'`,
        membership,
      );
      assert.equal(
        removed.rowCount,
        1,
        'LOCAL_DEMO_FOREIGN_MEMBERSHIP_CHANGED',
      );
    }
    await database.query('COMMIT');
  } catch (error) {
    await database.query('ROLLBACK');
    throw error;
  }
}

async function checkRetainedTeacherToken(request, database) {
  const path = `/classes/${classes[1].id}/dashboard`;
  const allowed = (p) =>
    request('teacher', p, { schema: contracts.dashboardResponseSchema });
  await allowed(path);
  await changeFixtureAssignment(database, false);
  try {
    const denied = await request('teacher', path, {
      expected: [404],
      schema: contracts.errorResponseSchema,
    });
    assert.equal(denied.data, undefined);
    await allowed(`/classes/${classes[0].id}/dashboard`);
  } finally {
    await changeFixtureAssignment(database, true);
  }
  await allowed(path);
}

export async function runDemoWalkthrough(ctx, state, evidenceDir) {
  assertLocalTarget(ctx);
  assert.ok(ctx.submitVerification, 'LOCAL_DEMO_DISPOSABLE_TARGET');
  assert.equal(
    ctx.projectDir,
    join(root, submitVerificationWorkspaceDirectory),
  );
  assertRuntimeTarget(state, submitVerificationTarget);
  const report = await runDisposableDemoHistory(
    state,
    evidenceDir,
    async (request, snapshot) => {
      await checkEnrollment(request, snapshot.classId);
      const review = (
        await request('teacher', `/signals/${snapshot.signalId}/review`, {
          method: 'PUT',
          body: {},
          schema: contracts.signalReviewResponseSchema,
        })
      ).data;
      assert.equal(review.reviewedAt, snapshot.reviewedAt);
      assert.equal(review.reviewedBy, teacherA);

      const database = new pg.Client({ connectionString: state.migrationUrl });
      await database.connect();
      try {
        const attempts = (
          await database.query(
            'SELECT id FROM app.attempts WHERE activity_id=$1 ORDER BY id',
            [snapshot.activityId],
          )
        ).rows.map((row) => row.id);
        assert.deepEqual(
          attempts,
          Object.values(snapshot.attempts)
            .map((item) => item.attemptId)
            .sort(),
        );
        const membership = await database.query(
          'SELECT id FROM app.class_memberships WHERE class_id=$1 AND user_id=$2 AND ended_at IS NULL',
          [snapshot.classId, classes[0].studentIds[0]],
        );
        assert.equal(membership.rowCount, 1);
        await checkRetainedTeacherToken(request, database);
        return {
          runDiagnoses: Object.values(snapshot.runs).map(
            (value) => value.diagnosis,
          ),
          persistedAttempts: attempts.length,
          helpStatus: 'SUPPORTED',
          sourceSha256: snapshot.sourceDigest,
          activeStudentMembershipsInClass: membership.rowCount,
          repeatedReview: {
            reviewedBy: review.reviewedBy,
            reviewedAt: review.reviewedAt,
          },
          teacherDashboardWithOriginalToken: {
            before: 200,
            reassigned: 404,
            otherAssignedClass: 200,
            restored: 200,
          },
        };
      } finally {
        await database.end();
      }
    },
  );
  assert.equal(
    report.status,
    'passed',
    `LOCAL_DEMO_WALKTHROUGH_FAILED_${report.step}`,
  );
  return report;
}
