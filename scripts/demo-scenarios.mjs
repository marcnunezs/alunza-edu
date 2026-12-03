import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { runRagAssay } from '@alunza/ai';
import {
  diagnosisCodeSchema,
  ragHelpSchema,
  signalReviewSchema,
  signalRuleTypeSchema,
  submitTechnicalResultSchema,
} from '@alunza/contracts';
import { evaluateInactivity } from '../apps/api/dist/signals/inactivity.js';
import { evaluateRepeatedError } from '../apps/api/dist/signals/repeated-error.js';
import { evaluateStagnation } from '../apps/api/dist/signals/stagnation.js';
import { embeddingDouble } from '../fixtures/ai/corpus.mjs';
import {
  activity,
  asOf,
  assignment,
  availableFrom,
  classroom,
  id,
  recordedReview,
  recordedSubmissions,
  rules,
  scenarioVersion,
  scope,
  source,
  teacher,
} from '../fixtures/demo/scenarios.mjs';

function signalExamples(submissions) {
  const activityFacts = {
    ...scope,
    state: activity.state,
    scopeEnabled: true,
    studentActive: true,
    enrollmentActive: true,
    enrolledAt: availableFrom,
    publishedAt: availableFrom,
    opensAt: null,
    closesAt: null,
    closedAt: null,
  };
  const snapshot = {
    revision: scenarioVersion,
    digest: createHash('sha256')
      .update(JSON.stringify(submissions))
      .digest('hex'),
    observedThrough: asOf,
  };
  const inactivityInput = {
    rule: rules[0],
    activity: activityFacts,
    snapshot,
    coverage: {
      status: 'CONTINUOUS',
      epoch: scenarioVersion,
      restartReason: null,
      sources: ['ACTIVITY_OPEN', 'RUN', 'ATTEMPT', 'HELP'].map((source) => ({
        source,
        since: availableFrom,
        through: asOf,
        referenceId: `${scenarioVersion}/${source}`,
      })),
    },
    events: submissions.map((submission) => ({
      ...scope,
      id: submission.id,
      source: 'ATTEMPT',
      type: 'ATTEMPT_SUBMITTED',
      schemaVersion: 1,
      occurredAt: submission.submittedAt,
      eligible: submission.technicalResult.infrastructureStatus === 'OK',
      infrastructureStatus: submission.technicalResult.infrastructureStatus,
    })),
  };
  const before = evaluateInactivity({
    ...inactivityInput,
    evaluationTime: '2026-11-22T11:59:59.999999Z',
  });
  assert.equal(before.reason, 'THRESHOLD_NOT_REACHED');
  const inactive = evaluateInactivity({
    ...inactivityInput,
    evaluationTime: asOf,
  });
  const attemptInput = {
    evaluationTime: asOf,
    activity: { ...activityFacts, assignmentId: assignment.id },
    submissions,
    snapshot: { ...snapshot, selectionComplete: true },
  };
  const repeated = evaluateRepeatedError({ ...attemptInput, rule: rules[1] });
  const stagnant = evaluateStagnation({ ...attemptInput, rule: rules[2] });
  assert.equal(inactive.evidence.lastAt, submissions.at(-1).submittedAt);
  assert.equal(inactive.evidence.elapsedMicroseconds, '604800000000');
  const lastThree = submissions.slice(-3).map((attempt) => attempt.id);
  assert.deepEqual(repeated.selectedAttemptIds, lastThree);
  assert.deepEqual(stagnant.selectedAttemptIds, lastThree);
  assert.equal(repeated.signature.diagnosisCode, 'FAILED_TEST');
  assert.deepEqual(
    stagnant.evidence.submissions.map((item) => item.visiblePassed),
    [0, 0, 0],
  );
  const results = [inactive, repeated, stagnant];
  assert.deepEqual(
    results.map((result) => result.type),
    signalRuleTypeSchema.options,
  );
  assert.deepEqual(
    results.map((result) => result.reason),
    [
      'INACTIVITY_THRESHOLD_REACHED',
      'REPEATED_DIAGNOSIS',
      'NON_INCREASING_VISIBLE_RESULTS',
    ],
  );
  return results.map((result, index) => {
    assert.equal(result.outcome, 'MATCH');
    assert.equal(result.evaluationTime, asOf);
    return {
      signalId: id(41 + index),
      type: result.type,
      ruleVersionId: result.ruleVersionId,
      evaluatedAt: result.evaluationTime,
      outcome: result.outcome,
      cause: result.cause,
    };
  });
}

async function helpExamples(attempt) {
  assert.equal(source.classId, attempt.classId);
  const sourceText = await readFile(source.filePath, 'utf8');
  const explanation =
    'Que un programa termine sin errores no garantiza que produzca el resultado esperado.';
  const hint =
    'Compara el valor retornado con un caso pequeño resuelto previamente.';
  const paragraph = sourceText
    .split(/\r?\n/)
    .find((line) => line.includes(explanation));
  assert.ok(
    paragraph?.includes(hint),
    'El fragmento ya no corresponde al apunte canónico.',
  );
  const ref = {
    source_id: id(31),
    source_version_id: id(32),
    chunk_id: id(33),
    locator: 'Diferenciar resultado y ejecución',
  };
  const chunk = { ...ref, text: paragraph, distance: 0 };
  const context = {
    actorId: scope.studentId,
    organizationId: scope.organizationId,
    classId: scope.classId,
    activityId: scope.activityId,
  };
  const results = [];
  for (const [mode, expected, expectedReason] of [
    ['empty-corpus', 'NO_EVIDENCE', 'NO_AUTHORIZED_EVIDENCE'],
    ['generation-failed', 'PROVIDER_UNAVAILABLE', 'PROVIDER_FAILURE'],
    ['generation-restored', 'SUPPORTED', 'VALIDATED_FIXTURE_EVIDENCE'],
  ]) {
    let generations = 0;
    const { help, reason } = await runRagAssay({
      diagnosis: attempt.technicalResult.diagnosisCode,
      query: '¿Cómo compruebo por qué el valor retornado difiere del esperado?',
      scope: context,
      embeddings: embeddingDouble,
      retrieval: {
        authorize: async (actual) => assert.deepEqual(actual, context),
        retrieve: async () => (mode === 'empty-corpus' ? [] : [chunk]),
        revalidate: async (actual, refs) => {
          assert.deepEqual(actual, context);
          return refs.length === 1 && refs[0].chunk_id === ref.chunk_id;
        },
      },
      evidence: {
        version: scenarioVersion,
        relevant: (chunks) => chunks,
        supports: (help, chunks) =>
          chunks.some(
            ({ text }) =>
              text.includes(help.explanation) && text.includes(help.hint),
          ),
      },
      generation: {
        generate: async ({ canonicalDiagnosis }) => {
          generations++;
          if (mode === 'generation-failed')
            throw new Error('Fallo simulado de generación.');
          return {
            diagnosis_code: canonicalDiagnosis,
            explanation,
            hint,
            source_refs: [ref],
            status: 'SUPPORTED',
          };
        },
      },
    });
    ragHelpSchema.parse(help);
    assert.equal(help.status, expected);
    assert.equal(reason, expectedReason);
    assert.equal(help.diagnosis_code, attempt.technicalResult.diagnosisCode);
    assert.deepEqual(help.source_refs, expected === 'SUPPORTED' ? [ref] : []);
    assert.equal(generations, mode === 'empty-corpus' ? 0 : 1);
    results.push({
      attemptId: attempt.id,
      mode,
      sourceFile: help.source_refs.length ? source.fileName : null,
      help,
    });
  }
  return results;
}

export async function verifyDemoScenarios() {
  const submissions = recordedSubmissions();
  const initial = globalThis.structuredClone(submissions);
  for (const { technicalResult } of submissions)
    submitTechnicalResultSchema.parse(technicalResult);
  assert.deepEqual(
    new Set(
      submissions.map(({ technicalResult }) => technicalResult.diagnosisCode),
    ),
    new Set(diagnosisCodeSchema.options),
  );
  const help = await helpExamples(submissions.at(-1));
  assert.deepEqual(submissions, initial);
  const signals = signalExamples(submissions);
  const review = signalReviewSchema.parse(recordedReview);
  assert.equal(
    review.signalId,
    signals.find(({ type }) => type === 'REPEATED_ERROR').signalId,
  );
  assert.equal(review.reviewedBy, classroom.teacherId);
  assert.equal(review.reviewedByName, teacher.displayName);
  assert.equal(review.classId, scope.classId);
  assert.equal(review.studentId, scope.studentId);
  assert.ok(Date.parse(review.reviewedAt) >= Date.parse(asOf));
  return {
    mode: 'OFFLINE_FICTITIOUS_FIXTURE',
    scenarioVersion,
    asOf,
    scope,
    diagnoses: submissions.map(({ id, submittedAt, technicalResult }) => ({
      attemptId: id,
      submittedAt,
      diagnosisCode: technicalResult.diagnosisCode,
      terminationReason: technicalResult.terminationReason,
      infrastructureStatus: technicalResult.infrastructureStatus,
    })),
    help,
    signals,
    review: { mode: 'RECORDED_FIXTURE', receipt: review },
  };
}

if (
  process.argv[1] &&
  resolve(process.argv[1]) === fileURLToPath(import.meta.url)
) {
  console.log(JSON.stringify(await verifyDemoScenarios(), null, 2));
}
