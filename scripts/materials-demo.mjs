import { readFile } from 'node:fs/promises';
import { createClient } from '@supabase/supabase-js';
import { materials } from '../fixtures/demo/materials.mjs';
import { classes } from '../fixtures/demo/academic.mjs';
import { context, readState, root } from './local.mjs';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import {
  assertLocalTarget,
  assertRuntimeTarget,
  developmentTarget,
  submitVerificationTarget,
} from './local-target.mjs';

// Explicit local demo command. It uploads fictitious content through the same
// authorized API as the UI. It never inserts synthetic production embeddings.
export async function seedDemoMaterials(ctx, state) {
  assertLocalTarget(ctx);
  const target = ctx.submitVerification
    ? submitVerificationTarget
    : developmentTarget;
  assertRuntimeTarget(state, target);
  if (ctx.projectId !== target.projectId)
    throw new Error('Destino inesperado para el corpus de demostración.');
  const { materialOperationResponseSchema } = await import('@alunza/contracts');
  const identities = JSON.parse(
    await readFile(join(root, 'fixtures/foundation/identity.json'), 'utf8'),
  );
  const tokens = new Map();
  const documents = [];
  for (const doc of materials) {
    const teacherId = classes.find(
      (entry) => entry.id === doc.classId,
    ).teacherId;
    if (!tokens.has(teacherId)) {
      const account = identities.users.find((entry) => entry.id === teacherId);
      const auth = createClient(state.authUrl, state.publishableKey, {
        auth: { persistSession: false, autoRefreshToken: false },
      });
      const result = await auth.auth.signInWithPassword({
        email: account.email,
        password: state.fixturePassword,
      });
      if (result.error || !result.data.session)
        throw new Error(
          'No se obtuvo la sesión docente ficticia. Ejecuta db:seed.',
        );
      tokens.set(teacherId, result.data.session.access_token);
    }
    const data = new globalThis.FormData();
    data.set('title', doc.title);
    data.set(
      'file',
      new globalThis.Blob([await readFile(doc.filePath)], {
        type:
          doc.format === 'PDF'
            ? 'application/pdf'
            : doc.format === 'MARKDOWN'
              ? 'text/markdown'
              : 'text/plain',
      }),
      doc.fileName,
    );
    const response = await fetch(
      `${ctx.apiUrl}/api/v1/classes/${doc.classId}/sources`,
      {
        method: 'POST',
        redirect: 'error',
        body: data,
        headers: {
          Authorization: `Bearer ${tokens.get(teacherId)}`,
          'Idempotency-Key': `canonical-material-${doc.key}`,
        },
        signal: AbortSignal.timeout(45000),
      },
    );
    if (!response.ok)
      throw new Error(
        `No se recibió el documento ficticio ${doc.key} (HTTP ${response.status}).`,
      );
    const result = materialOperationResponseSchema.parse(await response.json());
    const { source, version, job } = result.data;
    documents.push({
      key: doc.key,
      sourceId: source.id,
      versionId: version.id,
      generationId: job.generationId,
      jobId: job.id,
    });
    console.log(`${doc.key}: recibido; trabajo ${result.data.job.state}.`);
  }
  return documents;
}

if (
  process.argv[1] &&
  pathToFileURL(resolve(process.argv[1])).href === import.meta.url
) {
  const ctx = context();
  await seedDemoMaterials(ctx, await readState(ctx));
  console.log(
    'Seis documentos recibidos. Consulta Materiales para verificar disponibilidad; sin Azure configurado la indexación informa el motivo y permite reintentar.',
  );
}
