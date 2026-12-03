import { createHash } from 'node:crypto';
import identity from '../foundation/identity.json' with { type: 'json' };
import { activities, classes, exercises } from './academic.mjs';
import { materials } from './materials.mjs';

// An offline rehearsal. These identities refer to the canonical seed. All
// attempt, source, rule and episode IDs below belong only to this fixture.
export const scenarioVersion = 'demo-scenarios-1';
export const asOf = '2026-11-22T12:00:00.000000Z';
export const availableFrom = '2026-11-01T12:00:00.000000Z';
export const id = (n) =>
  `f0080200-0000-4000-8000-${String(n).padStart(12, '0')}`;
export const classroom = classes.find((entry) => entry.code === 'PROG1-B1');
export const activity = activities.find(
  (entry) => entry.classId === classroom.id && entry.state === 'PUBLISHED',
);
export const assignment = activity.exercises[0];
export const exercise = exercises.find(
  (entry) => entry.versionId === assignment.exerciseVersionId,
);
export const source = materials.find((entry) => entry.key === 'b1-debugging');
export const scope = {
  organizationId: classroom.organizationId,
  classId: classroom.id,
  activityId: activity.id,
  studentId: classroom.studentIds[0],
};
export const teacher = identity.users.find(
  (entry) => entry.id === classroom.teacherId,
);
const administrator = identity.users.find(
  (entry) =>
    entry.organizationId === scope.organizationId && entry.role === 'ADMIN',
);

const visibleTests = exercise.tests.filter(
  (test) => test.visibility === 'visible',
);
export const profile = {
  testsVersion: createHash('sha256')
    .update(JSON.stringify(exercise.tests))
    .digest('hex'),
  visibleTestIds: visibleTests.map((test) => test.id),
  runnerVersion: 'demo-fixture.v1',
  resultSchemaVersion: 'submission.v1',
  limits: exercise.executionLimits,
};
// Times and counters here are synthetic contract inputs, never measurements.
const caseRows = [
  ['SYNTAX_ERROR', 'STUDENT_SYNTAX'],
  ['RUNTIME_ERROR', 'STUDENT_EXCEPTION'],
  ['TIMEOUT', 'EXECUTION_DEADLINE'],
  ['UNKNOWN', 'RUNNER_FAILURE'],
  ['SUCCESS', 'COMPLETED'],
  ['FAILED_TEST', 'ASSERTION_FAILED'],
  ['FAILED_TEST', 'ASSERTION_FAILED'],
  ['FAILED_TEST', 'ASSERTION_FAILED'],
];

export function recordedSubmissions() {
  return caseRows.map(([diagnosisCode, terminationReason], index) => {
    const success = diagnosisCode === 'SUCCESS';
    const complete = success || diagnosisCode === 'FAILED_TEST';
    const technicalResult = {
      runnerVersion: profile.runnerVersion,
      diagnosisCode,
      terminationReason,
      infrastructureStatus: diagnosisCode === 'UNKNOWN' ? 'FAILED' : 'OK',
      visibleTestResults: complete
        ? visibleTests.map(({ id }) => ({
            id,
            passed: success,
            stdout: '',
            stderr: '',
          }))
        : [],
      visiblePassed: success ? visibleTests.length : 0,
      visibleTotal: visibleTests.length,
      hiddenChecksPassed: complete ? success : null,
      allRequiredPassed: success,
      outputTruncated: false,
      outputBytes: 0,
      runtimeMs: 0,
      lifecycleMs: 0,
    };
    return {
      ...scope,
      assignmentId: assignment.id,
      id: id(index + 1),
      mode: 'SUBMIT',
      confirmed: true,
      submittedAt: `2026-11-${String(index + 8).padStart(2, '0')}T12:00:00.000000Z`,
      eventSequence: String(index + 1),
      exerciseVersionId: exercise.versionId,
      profile,
      technicalResult,
    };
  });
}

export const rules = [
  ['INACTIVITY', { inactivityDays: 7 }],
  ['REPEATED_ERROR', { repeatedErrorAttempts: 3, repeatedErrorWindowDays: 14 }],
  ['STAGNATION', { stagnationAttempts: 3 }],
].map(([type, parameters], index) => ({
  id: id(21 + index),
  organizationId: scope.organizationId,
  type,
  version: 1,
  schemaVersion: 1,
  algorithmVersion: 'DEC005_V1',
  parameters,
  state: 'ACTIVE',
  createdBy: administrator.id,
  createdAt: availableFrom,
  activatedBy: administrator.id,
  validFrom: availableFrom,
  validTo: null,
}));

export const recordedReview = {
  signalId: id(42),
  classId: scope.classId,
  studentId: scope.studentId,
  state: 'REVIEWED',
  reviewedBy: teacher.id,
  reviewedByName: teacher.displayName,
  reviewedAt: '2026-11-22T12:01:00.000000Z',
};
