import assert from 'node:assert/strict';
import { test } from '@jest/globals';
import { classes } from '../../fixtures/demo/academic.mjs';
import {
  historyActivity,
  historyCases,
} from '../../fixtures/demo/classroom-history.mjs';
import {
  asOf,
  id,
  recordedSubmissions,
  rules,
} from '../../fixtures/demo/scenarios.mjs';
import { recordedWeek } from '../../scripts/demo-recorded-inactivity.mjs';
import { evaluateSignalBoundary } from '../../apps/api/dist/signals/signal-processing.js';
import { prepareClassroomHistory } from '../../scripts/demo-classroom-history.mjs';

test('ocho casos grabados, seis diagnósticos y solo uno de dos ejercicios completados', () => {
  assert.equal(historyActivity.exercises.filter((e) => e.required).length, 2);
  assert.equal(new Set(historyCases.map((entry) => entry.key)).size, 8);
  const source = recordedSubmissions();
  for (const example of historyCases) {
    assert.ok(
      source.some(
        (row) => row.technicalResult.diagnosisCode === example.diagnosis,
      ),
    );
    assert.match(example.code, /Historial ficticio grabado/);
  }
  assert.equal(new Set(historyCases.map((e) => e.diagnosis)).size, 6);
  assert.deepEqual(
    historyCases
      .filter((e) => e.diagnosis === 'SUCCESS')
      .map((e) => e.position),
    [0],
  );
  assert.ok(
    historyCases
      .slice(-3)
      .every((e) => e.position === 1 && e.diagnosis === 'FAILED_TEST'),
  );
  assert.equal(
    source.find((a) => a.technicalResult.diagnosisCode === 'UNKNOWN')
      .technicalResult.infrastructureStatus,
    'FAILED',
  );
});

test('la semana ficticia aplica el umbral al microsegundo y exige cobertura en cuatro fuentes', () => {
  const c = classes[0];
  const scope = {
    organizationId: c.organizationId,
    classId: c.id,
    studentId: c.studentIds[1],
    activityId: id(100),
  };
  const through = asOf.replace('000000', '437817');
  const rule = { ...rules[0], organizationId: scope.organizationId };
  const snapshot = {
    ...recordedWeek(scope, id(101), rule, through),
    snapshot: {
      id: id(102),
      digest: 'a'.repeat(64),
      revision: 'prueba',
      observedThrough: through,
      capturedAt: through,
    },
  };
  const boundary = { kind: 'INACTIVITY_DUE', at: through, reference: 'prueba' };
  const match = evaluateSignalBoundary(snapshot, boundary);
  assert.equal(match.outcome, 'MATCH');
  assert.equal(match.evidence.elapsedMicroseconds, '604800000000');
  assert.ok(
    match.evidence.coverageReferences.every((ref) =>
      ref.referenceId.includes('semana-grabada'),
    ),
  );
  assert.equal(
    evaluateSignalBoundary(snapshot, {
      ...boundary,
      at: through.replace('437817', '437816'),
    }).outcome,
    'NO_MATCH',
  );
  snapshot.coverage.sources.pop();
  assert.equal(
    evaluateSignalBoundary(snapshot, boundary).outcome,
    'NOT_VERIFIABLE',
  );
});

test('rechaza otro perfil y argumentos de conexión antes de acceder a la instalación', async () => {
  for (const args of [
    [],
    ['--profile', 'production'],
    ['--profile', 'reproduction', '--database', 'other'],
  ])
    await assert.rejects(
      prepareClassroomHistory(args),
      /DEMO_HISTORY_PROFILE_REQUIRED/,
    );
});
