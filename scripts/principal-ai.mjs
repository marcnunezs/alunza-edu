import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFile, realpath, rename, writeFile } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { parseArgs } from 'node:util';
import pg from 'pg';
import {
  evaluationProviderFingerprint,
  HELP_GENERATION_REQUEST_POLICY_VERSION,
  HELP_PROMPT_VERSION,
  HELP_SCHEMA_VERSION,
  HELP_VERIFICATION_PROMPT_VERSION,
} from '@alunza/ai';
import { classes, exercises } from '../fixtures/demo/academic.mjs';
import { materials, returnLessons } from '../fixtures/demo/materials.mjs';
import { localAiPlan, verifyRetailRates } from './local-ai-plan.mjs';
import {
  readLocalAzureDescriptor,
  readLocalAzureCredential,
} from './local-ai.mjs';
import {
  assertRuntimeTarget,
  localReproductionTarget,
} from './local-target.mjs';
import { readState, root } from './local.mjs';

const hash = (value) => createHash('sha256').update(value).digest('hex');
const markerName = 'principal-ai.json';
const descriptorHash = (value) =>
  hash(JSON.stringify(Object.entries(value).sort()));

async function fingerprint(db, ctx) {
  const { rows } = await db.query(
    'SELECT system_identifier::text AS id FROM pg_control_system()',
  );
  return hash(ctx.projectId + ':' + rows[0].id);
}
async function withDatabase(ctx, state, action) {
  assertRuntimeTarget(state, localReproductionTarget);
  assert.equal(ctx.projectId, localReproductionTarget.projectId);
  const db = new pg.Client({
    connectionString: state.migrationUrl,
    connectionTimeoutMillis: 5000,
    statement_timeout: 10000,
  });
  await db.connect();
  try {
    return await action(db);
  } finally {
    await db.end();
  }
}

async function demoScope(db) {
  const people = JSON.parse(
    await readFile(join(root, 'fixtures/foundation/identity.json'), 'utf8'),
  ).users;
  const sources = [];
  for (const material of materials) {
    const classroom = classes.find((c) => c.id === material.classId);
    const sha256 = hash(await readFile(material.filePath));
    const { rows } = await db.query(
      `SELECT s.id AS "sourceId", v.id AS "sourceVersionId" FROM app.sources s
       JOIN app.source_versions v ON v.id=s.current_version_id
       WHERE s.organization_id=$1 AND s.class_id=$2 AND s.owner_id=$3 AND v.content_hash=$4
         AND s.visibility='VISIBLE' AND s.archived_at IS NULL AND s.activity_id IS NULL`,
      [classroom.organizationId, classroom.id, classroom.teacherId, sha256],
    );
    assert.equal(rows.length, 1, 'PRINCIPAL_AI_FICTITIOUS_SOURCE_MISSING');
    sources.push({
      organizationId: classroom.organizationId,
      classId: classroom.id,
      actorId: people.find(
        (p) =>
          p.role === 'ADMIN' && p.organizationId === classroom.organizationId,
      ).id,
      ...rows[0],
      sha256,
    });
  }
  const help = [];
  const assignments = await db.query(
    `SELECT a.id, a.organization_id, a.class_id, e.exercise_version_id, v.statement
     FROM app.activities a JOIN app.activity_exercises e ON e.activity_id=a.id
     JOIN app.exercise_versions v ON v.id=e.exercise_version_id
     WHERE a.state IN ('PUBLISHED','CLOSED') ORDER BY a.id,v.id`,
  );
  for (const item of assignments.rows) {
    const classroom = classes.find(
      (c) =>
        c.id === item.class_id && c.organizationId === item.organization_id,
    );
    const exercise = exercises.find(
      (e) =>
        e.versionId === item.exercise_version_id &&
        e.organizationId === item.organization_id &&
        e.statement === item.statement,
    );
    if (!classroom || !exercise) continue;
    const codeHashes = [
      exercise.referenceSolution,
      exercise.incorrectSolution,
      exercise.starterCode,
    ].map(hash);
    if (exercise.title === 'Sumar dos números') {
      // The initial demo also contains a hand-entered version of the canonical
      // sum. Match only this complete example, including its two parameter names.
      const known = await db.query(
        `SELECT DISTINCT code_hash FROM app.attempts WHERE activity_id=$1 AND exercise_version_id=$2
          AND regexp_replace(code,'[[:space:]]+','','g')='module.exports.solve=functionsolve(a,b){returna+b;};' ORDER BY code_hash`,
        [item.id, exercise.versionId],
      );
      codeHashes.push(...known.rows.map((row) => row.code_hash));
    }
    for (const actorId of classroom.studentIds)
      help.push({
        organizationId: classroom.organizationId,
        classId: classroom.id,
        actorId,
        activityId: item.id,
        exerciseVersionId: exercise.versionId,
        codeHashes,
      });
  }
  assert.ok(help.length, 'PRINCIPAL_AI_NO_DEMO_EXERCISES');
  return { materials: sources, help };
}

// The last explicitly authorized version is the destination. Previous entries
// use the historical fingerprint format and must match as a complete pair.
const principalPromptVersions = [3, 4, 5, 6];
// The original Azure Retail rates were captured at enablement. Rotating a
// prompt neither looks up a new price nor reauthorizes the deployment.
export function principalPromptPlan(provider, profiles, embeddingFingerprint) {
  const destination = principalPromptVersions.at(-1);
  assert.ok(
    HELP_PROMPT_VERSION === `help-es-${destination}` &&
      HELP_VERIFICATION_PROMPT_VERSION === `help-review-es-${destination}` &&
      HELP_SCHEMA_VERSION === 'rag-help-1' &&
      HELP_GENERATION_REQUEST_POLICY_VERSION === 'help-generation-request-4',
    'PRINCIPAL_AI_UNEXPECTED_PROMPT_BUILD',
  );
  const target = {};
  const previous = principalPromptVersions
    .slice(0, -1)
    .map((version) => ({ version }));
  for (const phase of ['EMBEDDING', 'GENERATION', 'REVIEW']) {
    const embedding = phase === 'EMBEDDING';
    const generation = phase === 'GENERATION';
    const config = profiles[phase];
    const profile = embedding
      ? {
          id: provider.AI_CONFIGURATION_ID,
          model: provider.AI_EMBEDDING_MODEL,
          dimensions: Number(provider.AI_EMBEDDING_DIMENSIONS),
        }
      : {
          id: provider.AI_GENERATION_CONFIGURATION_ID,
          model: generation
            ? provider.AI_GENERATION_MODEL
            : provider.AI_VERIFICATION_MODEL,
        };
    const azure = {
      baseURL: provider.AI_AZURE_BASE_URL,
      deployment: embedding
        ? provider.AI_EMBEDDING_DEPLOYMENT
        : generation
          ? provider.AI_GENERATION_DEPLOYMENT
          : provider.AI_VERIFICATION_DEPLOYMENT,
      authMode: provider.AI_AUTH_MODE,
      ...(!embedding && { tokenizer: provider.AI_GENERATION_TOKENIZER }),
    };
    assert.ok(
      config &&
        Object.keys(config).length === Object.keys(profile).length + 3 &&
        Object.entries(profile).every(([k, value]) => config[k] === value) &&
        typeof config.inputMicroUsdPerMillion === 'string' &&
        typeof config.outputMicroUsdPerMillion === 'string' &&
        /^[1-9][0-9]{0,12}$/.test(config.inputMicroUsdPerMillion) &&
        (embedding
          ? config.outputMicroUsdPerMillion === '0'
          : /^[1-9][0-9]{0,12}$/.test(config.outputMicroUsdPerMillion)),
      'PRINCIPAL_AI_PROFILE_CHANGED',
    );
    const current = evaluationProviderFingerprint({
      phase,
      provider: 'AZURE',
      profile,
      azure,
    });
    if (embedding) {
      assert.ok(
        current === config.fingerprint && current === embeddingFingerprint,
        'PRINCIPAL_AI_EMBEDDING_CHANGED',
      );
      continue;
    }
    // The historical serializer includes the prompt version in the hash.
    // These historical versions used the same schema and generation policy.
    for (const pair of previous) {
      pair[phase] = hash(
        JSON.stringify({
          phase,
          ...profile,
          ...azure,
          schemaVersion: 'rag-help-1',
          promptVersion: generation
            ? `help-es-${pair.version}`
            : `help-review-es-${pair.version}`,
          ...(generation && {
            requestPolicyVersion: 'help-generation-request-4',
          }),
        }),
      );
    }
    target[phase] = current;
  }
  assert.ok(
    profiles.GENERATION.inputMicroUsdPerMillion ===
      profiles.REVIEW.inputMicroUsdPerMillion &&
      profiles.GENERATION.outputMicroUsdPerMillion ===
        profiles.REVIEW.outputMicroUsdPerMillion,
    'PRINCIPAL_AI_RATES_CHANGED',
  );
  const phases = ['GENERATION', 'REVIEW'];
  if (phases.every((phase) => profiles[phase].fingerprint === target[phase]))
    return { current: true, target };
  assert.ok(
    previous.some((pair) =>
      phases.every((phase) => profiles[phase].fingerprint === pair[phase]),
    ),
    'PRINCIPAL_AI_UNRECOGNIZED_PROMPTS',
  );
  return { current: false, target };
}

async function refreshPrincipalPrompts(ctx, apply) {
  const state = await readState(ctx);
  const marker = JSON.parse(
    await readFile(join(ctx.projectDir, '.local', markerName), 'utf8'),
  );
  const provider = await readLocalAzureDescriptor(marker.descriptor);
  return withDatabase(ctx, state, async (db) => {
    await db.query(
      apply ? 'BEGIN' : 'BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY',
    );
    try {
      const destination = await fingerprint(db, ctx);
      assert.equal(
        destination,
        marker.destinationFingerprint,
        'PRINCIPAL_AI_WRONG_DATABASE',
      );
      const { rows } = await db.query(
        `SELECT manifest,embedding_fingerprint FROM app_private.principal_ai_grant
         WHERE singleton AND allocation_id=$1 AND manifest->>'destinationFingerprint'=$2 AND manifest->>'descriptorHash'=$3
         ${apply ? 'FOR UPDATE' : ''}`,
        [marker.allocationId, destination, descriptorHash(provider)],
      );
      assert.equal(rows.length, 1, 'PRINCIPAL_AI_GRANT_MISSING');
      const grant = rows[0];
      const plan = principalPromptPlan(
        provider,
        grant.manifest.profiles,
        grant.embedding_fingerprint,
      );
      if (apply && !plan.current) {
        // Keep every other manifest and grant field (including the live
        // reservation counter) intact. No historical receipt is rewritten.
        const changed = await db.query(
          `UPDATE app_private.principal_ai_grant SET manifest =
             jsonb_set(jsonb_set(manifest,'{profiles,GENERATION,fingerprint}',to_jsonb($3::text),false),
               '{profiles,REVIEW,fingerprint}',to_jsonb($4::text),false)
           WHERE singleton AND allocation_id=$1 AND manifest=$2::jsonb`,
          [
            marker.allocationId,
            grant.manifest,
            plan.target.GENERATION,
            plan.target.REVIEW,
          ],
        );
        assert.equal(changed.rowCount, 1, 'PRINCIPAL_AI_GRANT_CHANGED');
      }
      await db.query(apply ? 'COMMIT' : 'ROLLBACK');
      return {
        status:
          plan.current || apply
            ? 'PRINCIPAL_AI_PROMPTS_CURRENT'
            : 'PRINCIPAL_AI_PROMPTS_UPDATE_AVAILABLE',
        changedProfiles: apply && !plan.current ? 2 : 0,
      };
    } catch (error) {
      await db.query('ROLLBACK');
      throw error;
    }
  });
}

// Maintenance credentials stay in the launcher. The serving API receives only
// the application role, the Azure credential and the installation's allocation.
export async function principalAzureEnvironment(ctx, state, marker) {
  return withDatabase(ctx, state, async (db) => {
    assert.equal(
      await fingerprint(db, ctx),
      marker.destinationFingerprint,
      'PRINCIPAL_AI_WRONG_DATABASE',
    );
    const { rows } = await db.query(
      'SELECT manifest, calibration_artifact AS artifact FROM app_private.principal_ai_grant WHERE allocation_id=$1',
      [marker.allocationId],
    );
    assert.equal(rows.length, 1, 'PRINCIPAL_AI_GRANT_MISSING');
    const { manifest, artifact } = rows[0];
    const provider = await readLocalAzureDescriptor(marker.descriptor);
    assert.equal(
      descriptorHash(provider),
      manifest.descriptorHash,
      'PRINCIPAL_AI_DESCRIPTOR_CHANGED',
    );
    const lessonSources = [];
    for (const lesson of returnLessons) {
      const material = materials.find(
        (item) => item.key === lesson.materialKey,
      );
      const sha256 = hash(await readFile(material.filePath));
      const source = manifest.materials.find(
        (item) => item.classId === material.classId && item.sha256 === sha256,
      );
      if (!source) continue;
      for (const exerciseVersionId of lesson.exerciseVersionIds) {
        if (
          manifest.help.some(
            (item) =>
              item.classId === source.classId &&
              item.exerciseVersionId === exerciseVersionId,
          )
        )
          lessonSources.push({
            exerciseVersionId,
            sourceVersionId: source.sourceVersionId,
          });
      }
    }
    return {
      ...provider,
      ...(await readLocalAzureCredential(marker.credential)),
      ENVIRONMENT: 'local',
      ALUNZA_PRINCIPAL_AI_ALLOCATION: marker.allocationId,
      ALUNZA_PRINCIPAL_AI_LESSON_SOURCES: JSON.stringify(lessonSources),
      HELP_CALIBRATION_JSON: JSON.stringify(artifact),
      HELP_CALIBRATION_CORPUS_SHA256: artifact.measurement.binding.corpusHash,
    };
  });
}

export async function enablePrincipalAi(ctx, args) {
  const { values } = parseArgs({
    args,
    options: {
      'ledger-workspace': { type: 'string' },
      'public-env': { type: 'string' },
      credentials: { type: 'string' },
      'calibration-run': { type: 'string' },
    },
  });
  assert.ok(
    values['ledger-workspace'] &&
      values['public-env'] &&
      values.credentials &&
      values['calibration-run'],
    'PRINCIPAL_AI_OPTIONS_REQUIRED',
  );
  const descriptor = await realpath(values['public-env']);
  const credential = await realpath(values.credentials);
  const provider = await readLocalAzureDescriptor(descriptor);
  await readLocalAzureCredential(credential);
  const rates = await verifyRetailRates();
  const { profiles } = localAiPlan({
    provider,
    rates,
    fingerprint: null,
    authorization: null,
    latency: false,
  });
  const state = await readState(ctx);
  const { allocatePrincipalAiBudget } =
    await import('./principal-ai-ledger.mjs');
  return withDatabase(ctx, state, async (db) => {
    const scope = await demoScope(db);
    const destinationFingerprint = await fingerprint(db, ctx);
    await db.query(
      'SELECT allocation_id FROM app_private.principal_ai_grant LIMIT 0',
    );
    const allocation = await allocatePrincipalAiBudget({
      ledgerWorkspace: values['ledger-workspace'],
      destinationId: ctx.projectId,
      destinationFingerprint,
      runId: values['calibration-run'],
      embeddingFingerprint: profiles.EMBEDDING.fingerprint,
    });
    assert.deepEqual(
      scope.materials.map((s) => s.sha256).sort(),
      [...allocation.sourceHashes].sort(),
      'PRINCIPAL_AI_CORPUS_DIFFERS',
    );
    const manifest = {
      profiles,
      ...scope,
      descriptorHash: descriptorHash(provider),
      destinationFingerprint,
    };
    await db.query('BEGIN');
    const admitted = await db.query(
      `INSERT INTO app_private.principal_ai_grant(allocation_id,cap_micro_usd,manifest,calibration_artifact,calibration_hash,embedding_fingerprint)
       VALUES($1,$2,$3,$4,$5,$6) ON CONFLICT(singleton) DO NOTHING RETURNING allocation_id`,
      [
        allocation.allocationId,
        allocation.capMicroUsd,
        manifest,
        allocation.artifact,
        allocation.artifactHash,
        profiles.EMBEDDING.fingerprint,
      ],
    );
    if (!admitted.rowCount) {
      const same = await db.query(
        'SELECT 1 FROM app_private.principal_ai_grant WHERE allocation_id=$1 AND manifest=$2 AND cap_micro_usd=$3 AND calibration_hash=$4',
        [
          allocation.allocationId,
          manifest,
          allocation.capMicroUsd,
          allocation.artifactHash,
        ],
      );
      assert.equal(same.rowCount, 1, 'PRINCIPAL_AI_GRANT_CHANGED');
    }
    await db.query(
      'SELECT app_private.material_switch_embedding_profile($1,$2,$3,$4,$5,$6)',
      [
        'materials-fixture-3d-v1',
        'test-fixture-only',
        3,
        profiles.EMBEDDING.id,
        profiles.EMBEDDING.model,
        profiles.EMBEDDING.dimensions,
      ],
    );
    await db.query('COMMIT');
    const marker = {
      allocationId: allocation.allocationId,
      destinationFingerprint,
      descriptor,
      credential,
    };
    const path = join(ctx.projectDir, '.local', markerName);
    await writeFile(path + '.tmp', JSON.stringify(marker) + '\n', {
      mode: 0o600,
    });
    await rename(path + '.tmp', path);
    return {
      status: 'PRINCIPAL_AI_CONFIGURED',
      provider: 'AZURE',
      materials: scope.materials.length,
      capMicroUsd: allocation.capMicroUsd,
    };
  });
}

if (
  process.argv[1] &&
  import.meta.url === pathToFileURL(resolve(process.argv[1])).href
) {
  try {
    const { values } = parseArgs({
      options: { apply: { type: 'boolean', default: false } },
    });
    const { localReproductionContext } = await import('./local-workspace.mjs');
    assert.ok(
      localReproductionContext.projectId.startsWith(
        'alunza-edu-laboratorio-pkg-',
      ),
      'PRINCIPAL_AI_WRONG_DATABASE',
    );
    console.log(
      JSON.stringify(
        await refreshPrincipalPrompts(localReproductionContext, values.apply),
      ),
    );
  } catch (error) {
    console.error(
      /^PRINCIPAL_AI_[A-Z_]+$/.test(error.message)
        ? error.message
        : 'PRINCIPAL_AI_PROMPT_UPDATE_FAILED',
    );
    process.exitCode = 1;
  }
}
