import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import { parseArgs } from 'node:util';
import { createClient } from '@supabase/supabase-js';
import * as c from '@alunza/contracts';
import {
  additionalStudents,
  classes,
  exercises,
} from '../fixtures/demo/academic.mjs';
import { EvaluationJournal, sha256 } from './evaluation-client.mjs';
import { createDemoRequester } from './local-demo-check.mjs';
import {
  assertRuntimeTarget,
  localReproductionTarget as target,
} from './local-target.mjs';
import {
  inspectLocalWorkspace,
  localReproductionContext as context,
} from './local-workspace.mjs';
import { readState, root } from './local.mjs';

const { values } = parseArgs({
  options: {
    profile: { type: 'string' },
    'read-only': { type: 'boolean', default: false },
  },
});
assert.equal(values.profile, 'reproduction');
const status = await inspectLocalWorkspace('reproduction');
assert.ok(
  status.status === 'READY' && status.ai === 'TEST_EXPLICIT',
  'PARIDAD_REQUIERE_COPIA_TEST',
);
const runtime = await readState(context);
assertRuntimeTarget(runtime, target);
const classroom = classes[0],
  actor = additionalStudents[0],
  exercise = exercises.find(
    (x) =>
      x.organizationId === classroom.organizationId &&
      x.title === 'Identificar un número par',
  );
const teacher = JSON.parse(
  await readFile(join(root, 'fixtures/foundation/identity.json'), 'utf8'),
).users.find((x) => x.id === classroom.teacherId);
const folder = join(root, 'fixtures/demo/scenarios');
const recorded = JSON.parse(
  await readFile(join(folder, 'paridad-azure.json'), 'utf8'),
);
const pdf = await readFile(join(folder, recorded.archivo));
assert.equal(sha256(pdf), recorded.sha256);
const tokens = new Map();
for (const account of [teacher, actor]) {
  const auth = createClient(runtime.authUrl, runtime.publishableKey, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
  const out = await auth.auth.signInWithPassword({
    email: account.email,
    password: runtime.fixturePassword,
  });
  assert.ok(!out.error && out.data.session, 'PARIDAD_ACCESO_DENEGADO');
  tokens.set(account.id, out.data.session.access_token);
}
const request = createDemoRequester(tokens, values['read-only'], fetch, target);
const journalPath = join(context.projectDir, '.local', 'paridad-demo.json');
const lock = new EvaluationJournal(journalPath, {});
await lock.lock();
try {
  const journal = await EvaluationJournal.load(journalPath, 'paridad-demo-1');
  async function once(name, signature, execute) {
    if (values['read-only'])
      assert.ok(
        journal.value.operations[name]?.result,
        'PARIDAD_HISTORIA_INCOMPLETA',
      );
    const op = await journal.intent(name, signature);
    if (!op.result) {
      op.result = await execute(op.key);
      await journal.save();
    }
    return op.result;
  }
  async function poll(read, complete) {
    const deadline = Date.now() + 90_000;
    do {
      const item = await read();
      if (complete(item)) return item;
      await delay(300);
    } while (Date.now() < deadline);
    throw new Error('PARIDAD_TIEMPO_AGOTADO');
  }
  const activityBody = {
    title: recorded.titulo,
    instructions:
      'Investiga cómo decidir si una cantidad de fichas puede agruparse por parejas. Predice el resultado para cantidades pares e impares.',
    type: 'FORMATIVE',
    opensAt: null,
    closesAt: null,
    exercises: [
      { exerciseVersionId: exercise.versionId, position: 0, required: true },
    ],
  };
  const id = await once(
    'actividad',
    activityBody,
    async (key) =>
      (
        await request(teacher.id, `/classes/${classroom.id}/activities`, {
          method: 'POST',
          key,
          body: activityBody,
          schema: c.activityResponseSchema,
          expected: [201],
        })
      ).data.id,
  );
  const activity = () =>
    request(teacher.id, `/activities/${id}`, {
      schema: c.activityResponseSchema,
    }).then((result) => result.data);
  const assignment = (await activity()).exercises[0];
  const src = await once(
    'pdf',
    { id, sha256: recorded.sha256 },
    async (key) => {
      const form = new globalThis.FormData();
      form.set('activityId', id);
      form.set('title', 'Paridad en parejas: el resto y el cociente');
      form.set(
        'file',
        new globalThis.Blob([pdf], { type: 'application/pdf' }),
        recorded.archivo,
      );
      return (
        await request(teacher.id, `/classes/${classroom.id}/sources`, {
          method: 'POST',
          key,
          form,
          schema: c.materialOperationResponseSchema,
          expected: [202],
        })
      ).data.source.id;
    },
  );
  const doc = await poll(
    () =>
      request(teacher.id, `/sources/${src}`, {
        schema: c.materialSourceResponseSchema,
      }).then((r) => r.data),
    (d) => {
      assert.notEqual(d.latestJob?.state, 'FAILED', 'PARIDAD_PDF_FALLIDO');
      return d.availability === 'READY';
    },
  );
  assert.equal(doc.activityId, id);
  assert.equal(doc.activeVersion.sha256, recorded.sha256);
  const draft = await activity();
  if (draft.state === 'DRAFT')
    await once(
      'publicacion',
      { id },
      async (key) =>
        (
          await request(teacher.id, `/activities/${id}/publish`, {
            method: 'POST',
            key,
            body: {},
            revision: draft.revision,
            schema: c.activityResponseSchema,
          })
        ).data.id,
    );
  assert.equal((await activity()).state, 'PUBLISHED');
  const retrieved = await request(
    actor.id,
    `/sources/${src}/versions/${doc.activeVersion.id}/content`,
    { binary: true },
  );
  assert.equal(sha256(retrieved), recorded.sha256);
  const route = `/activities/${id}/exercises/${assignment.id}/attempts`;
  async function submit(label, code, diagnosis) {
    const body = { exerciseVersionId: assignment.exerciseVersionId, code };
    const attemptId = await once(
      label,
      body,
      async (key) =>
        (
          await request(actor.id, route, {
            method: 'POST',
            key,
            body,
            schema: c.attemptResponseSchema,
            expected: [201],
          })
        ).data.attemptId,
    );
    const attempt = (
      await request(actor.id, `/attempts/${attemptId}`, {
        schema: c.attemptResponseSchema,
      })
    ).data;
    assert.equal(attempt.code, code);
    assert.equal(attempt.technicalResult.diagnosisCode, diagnosis);
    return attempt;
  }
  const wrong = await submit('intento-inicial', recorded.codigo, 'FAILED_TEST');
  const requestId = await once(
    'pista-test',
    { attemptId: wrong.attemptId },
    async (key) =>
      (
        await request(
          actor.id,
          `/attempts/${wrong.attemptId}/feedback-requests`,
          {
            method: 'POST',
            key,
            body: { kind: 'HINT', hintLevel: 1 },
            schema: c.helpRequestResponseSchema,
            expected: [202],
          },
        )
      ).data.id,
  );
  const job = await poll(
    () =>
      request(actor.id, `/feedback-requests/${requestId}`, {
        schema: c.helpRequestResponseSchema,
      }).then((x) => x.data),
    (x) => {
      assert.notEqual(x.state, 'FAILED', 'PARIDAD_PISTA_FALLIDA');
      return x.state === 'SUCCEEDED';
    },
  );
  const feedback = (
    await request(actor.id, `/feedback/${job.feedbackId}`, {
      schema: c.helpFeedbackResponseSchema,
    })
  ).data;
  assert.equal(feedback.attemptId, wrong.attemptId);
  assert.notEqual(feedback.status, 'PROVIDER_UNAVAILABLE');
  if (feedback.status === 'SUPPORTED' && !feedback.viewedAt)
    await request(actor.id, `/feedback/${feedback.id}/viewed`, {
      method: 'POST',
      body: { presentationToken: feedback.presentationToken },
      schema: c.helpFeedbackResponseSchema,
    });
  const correct = await submit(
    'intento-corregido',
    'module.exports.solve = function solve(n) { return n % 2 === 0; };',
    'SUCCESS',
  );
  console.log(
    JSON.stringify(
      {
        web: target.webUrl + `/actividades/${id}/ejercicios/${assignment.id}`,
        alumno: actor.email,
        actividad: id,
        documento: src,
        sha256: recorded.sha256,
        intentoInicial: wrong.attemptNumber,
        intentoCorregido: correct.attemptNumber,
        pistaTest: feedback.status,
        proveedor: 'TEST',
      },
      null,
      2,
    ),
  );
} finally {
  await lock.close();
}
