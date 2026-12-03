import assert from 'node:assert/strict';
import { createHash, randomUUID } from 'node:crypto';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import { createClient } from '@supabase/supabase-js';
import pg from 'pg';
import {
  activities,
  additionalStudents,
  classes,
  exercises,
} from '../fixtures/demo/academic.mjs';
import { materials } from '../fixtures/demo/materials.mjs';
import {
  localSocketPath,
  resolveDockerEndpoint,
} from '../infra/runner/docker-engine.mjs';
import { root, run, seed } from './local.mjs';
import {
  assertRuntimeTarget,
  submitVerificationTarget as target,
} from './local-target.mjs';
import { seedDemoMaterials } from './materials-demo.mjs';
import { readCoverageCandidate } from './quality-coverage.mjs';
import { startupPhaseTimings } from './lab-observability.mjs';
import {
  buildApi,
  report,
  testApi,
  withTestEnvironment,
} from './test-environment.mjs';

const sha256 = (bytes) => createHash('sha256').update(bytes).digest('hex');
const sorted = (rows) =>
  rows.toSorted((a, b) =>
    JSON.stringify(a).localeCompare(JSON.stringify(b), 'en'),
  );
const foundation = JSON.parse(
  await readFile(join(root, 'fixtures/foundation/identity.json'), 'utf8'),
);
const people = [...foundation.users, ...additionalStudents];

async function version() {
  const git = await run('git', ['rev-parse', '--show-toplevel'], {
    allowFailure: true,
  });
  if (git.code !== 0 || resolve(git.stdout.trim()) !== root)
    return { versionSource: 'verificar con runner-candidate' };
  return {
    versionSource: 'quality-coverage',
    ...(await readCoverageCandidate()),
  };
}

async function waitForCorpus(database) {
  const deadline = Date.now() + 90_000;
  do {
    const { rows } = await database.query(
      'SELECT lifecycle_status FROM app.material_jobs',
    );
    assert.equal(rows.length, 6, 'DEMO_SEED_JOB_COUNT');
    assert.ok(
      !rows.some((row) =>
        ['FAILED', 'CANCELLED'].includes(row.lifecycle_status),
      ),
      'DEMO_SEED_JOB_FAILED',
    );
    if (rows.every((row) => row.lifecycle_status === 'SUCCEEDED')) return;
    await delay(300);
  } while (Date.now() < deadline);
  throw new Error('DEMO_SEED_MATERIAL_TIMEOUT');
}

async function inventory(database, state, receipts) {
  const relations = {};
  async function matches(label, sql, expected) {
    const { rows } = await database.query({ text: sql, rowMode: 'array' });
    relations[label] = sorted(rows);
    assert.deepEqual(
      relations[label],
      sorted(expected),
      'DEMO_SEED_' + label.toUpperCase(),
    );
  }
  await matches(
    'organizations',
    'SELECT id FROM app.organizations',
    foundation.organizations.map((o) => [o.id]),
  );
  await matches(
    'auth',
    'SELECT id,email FROM auth.users',
    people.map((u) => [u.id, u.email]),
  );
  await matches(
    'profiles',
    'SELECT id,email_normalized,account_state FROM app.profiles',
    people.map((u) => [u.id, u.email, u.accountState]),
  );
  await matches(
    'members',
    'SELECT organization_id,user_id,role,state FROM app.organization_memberships',
    people.map((u) => [u.organizationId, u.id, u.role, u.membershipState]),
  );
  await matches(
    'classes',
    'SELECT id,organization_id,teacher_id,course_id FROM app.classes',
    classes.map((c) => [c.id, c.organizationId, c.teacherId, c.courseId]),
  );
  await matches(
    'enrollment',
    'SELECT organization_id,class_id,user_id FROM app.class_memberships',
    classes.flatMap((c) =>
      c.studentIds.map((s) => [c.organizationId, c.id, s]),
    ),
  );
  await matches(
    'exercises',
    'SELECT id,organization_id,owner_id,current_version_id FROM app.exercises',
    exercises.map((e) => [e.id, e.organizationId, e.ownerId, e.versionId]),
  );
  await matches(
    'versions',
    'SELECT id,exercise_id,organization_id,language FROM app.exercise_versions',
    exercises.map((e) => [e.versionId, e.id, e.organizationId, 'javascript']),
  );
  await matches(
    'activity',
    'SELECT id,organization_id,class_id,state FROM app.activities',
    activities.map((a) => [a.id, a.organizationId, a.classId, a.state]),
  );
  await matches(
    'assignments',
    'SELECT id,organization_id,activity_id,exercise_version_id,position,required FROM app.activity_exercises',
    activities.flatMap((a) =>
      a.exercises.map((e) => [
        e.id,
        a.organizationId,
        a.id,
        e.exerciseVersionId,
        e.position,
        e.required,
      ]),
    ),
  );
  await waitForCorpus(database);
  const { rows: sources } =
    await database.query(`SELECT s.id,s.organization_id,s.class_id,s.owner_id,s.title,
    v.id AS version,v.original_name,v.content_hash,v.storage_object_key,g.id AS generation,
    g.index_status,g.chunk_count,j.id AS job FROM app.sources s
    JOIN app.source_versions v ON v.id=s.current_version_id
    JOIN app.source_index_generations g ON g.id=v.current_generation_id
    JOIN app.material_jobs j ON j.generation_id=g.id ORDER BY s.id`);
  assert.equal(sources.length, 6, 'DEMO_SEED_SOURCES');
  const storage = createClient(state.authUrl, state.authAdminKey, {
    auth: { persistSession: false, autoRefreshToken: false },
  }).storage.from('materials');
  for (const doc of materials) {
    const receipt = receipts.find((r) => r.key === doc.key);
    const source = sources.find((s) => s.id === receipt.sourceId);
    const classroom = classes.find((c) => c.id === doc.classId);
    assert.ok(
      source && source.chunk_count > 0 && source.index_status === 'READY',
      'DEMO_SEED_GENERATION',
    );
    assert.deepEqual(
      [
        source.organization_id,
        source.class_id,
        source.owner_id,
        source.title,
        source.original_name,
        source.version,
        source.generation,
        source.job,
      ],
      [
        classroom.organizationId,
        doc.classId,
        classroom.teacherId,
        doc.title,
        doc.fileName,
        receipt.versionId,
        receipt.generationId,
        receipt.jobId,
      ],
      'DEMO_SEED_DOCUMENT_RELATION',
    );
    const expected = sha256(await readFile(doc.filePath));
    const original = await storage.download(source.storage_object_key);
    assert.ok(!original.error && original.data, 'DEMO_SEED_ORIGINAL_MISSING');
    assert.equal(source.content_hash, expected, 'DEMO_SEED_CONTENT_HASH');
    assert.equal(
      sha256(Buffer.from(await original.data.arrayBuffer())),
      expected,
      'DEMO_SEED_ORIGINAL_HASH',
    );
  }
  await matches(
    'objects',
    "SELECT name FROM storage.objects WHERE bucket_id='materials'",
    sources.map((s) => [s.storage_object_key]),
  );
  await matches(
    'sourceIds',
    'SELECT id FROM app.sources',
    receipts.map((r) => [r.sourceId]),
  );
  await matches(
    'versionIds',
    'SELECT id FROM app.source_versions',
    receipts.map((r) => [r.versionId]),
  );
  await matches(
    'generationIds',
    'SELECT id FROM app.source_index_generations',
    receipts.map((r) => [r.generationId]),
  );
  const { rows: chunks } = await database.query(
    'SELECT id,source_id,generation_id,content_hash FROM app.source_chunks ORDER BY id',
  );
  const counts = {
    organizations: relations.organizations.length,
    administrators: relations.members.filter((m) => m[2] === 'ADMIN').length,
    teachers: relations.members.filter((m) => m[2] === 'TEACHER').length,
    students: relations.members.filter((m) => m[2] === 'STUDENT').length,
    classes: relations.classes.length,
    exercises: relations.exercises.length,
    documents: sources.length,
  };
  assert.deepEqual(
    Object.values(counts),
    [2, 2, 2, 8, 3, 10, 6],
    'DEMO_SEED_TOTALS',
  );
  const organizations = foundation.organizations.map(({ id }) => {
    const roles = relations.members
      .filter(([org]) => org === id)
      .map((row) => row[2]);
    return {
      id,
      administrators: roles.filter((role) => role === 'ADMIN').length,
      teachers: roles.filter((role) => role === 'TEACHER').length,
      students: roles.filter((role) => role === 'STUDENT').length,
      exercises: relations.exercises.filter((row) => row[1] === id).length,
      classes: relations.classes.filter((row) => row[1] === id).length,
    };
  });
  for (const [index, org] of organizations.entries())
    assert.deepEqual(
      [
        org.administrators,
        org.teachers,
        org.students,
        org.exercises,
        org.classes,
      ],
      [1, 1, 4, 5, index === 0 ? 2 : 1],
      'DEMO_SEED_ORGANIZATION_DISTRIBUTION',
    );
  const enrollmentPerClass = classes.map(
    ({ id }) => relations.enrollment.filter((row) => row[1] === id).length,
  );
  const documentsPerClass = classes.map(
    ({ id }) => sources.filter((s) => s.class_id === id).length,
  );
  const activityStates = Object.fromEntries(
    ['DRAFT', 'PUBLISHED', 'CLOSED'].map((state) => [
      state,
      relations.activity.filter((row) => row[3] === state).length,
    ]),
  );
  assert.deepEqual(
    enrollmentPerClass,
    [2, 2, 4],
    'DEMO_SEED_ENROLLMENT_DISTRIBUTION',
  );
  assert.deepEqual(
    documentsPerClass,
    [2, 2, 2],
    'DEMO_SEED_DOCUMENT_DISTRIBUTION',
  );
  assert.deepEqual(
    activityStates,
    { DRAFT: 3, PUBLISHED: 3, CLOSED: 3 },
    'DEMO_SEED_ACTIVITY_STATES',
  );
  return {
    counts,
    storageObjects: relations.objects.length,
    assignments: relations.assignments.length,
    chunks: chunks.length,
    organizations,
    enrollmentPerClass,
    documentsPerClass,
    activityStates,
    role: 'teacher API upload; independent local Storage readback',
    identitySha256: sha256(JSON.stringify({ relations, sources, chunks })),
  };
}

const id = randomUUID();
const evidenceDir = join(root, '.local/evidence/imp-08-02', id);
const result = {
  schemaVersion: 1,
  runId: id,
  projectId: target.projectId,
  environment: 'LAB TEST',
  provider: 'TEST',
  startedAt: new Date().toISOString(),
  passes: [],
};
let stage = 'preflight';
try {
  assert.equal(process.argv.length, 2, 'DEMO_SEED_UNEXPECTED_ARGUMENT');
  assert.ok(!process.env.ALUNZA_TEST_PROFILE, 'DEMO_SEED_PROFILE_UNEXPECTED');
  localSocketPath(await resolveDockerEndpoint((args) => run('docker', args)));
  result.version = await version();
  await mkdir(evidenceDir, { recursive: true });
  stage = 'build';
  await buildApi();
  stage = 'controlled-scenarios';
  const { verifyDemoScenarios } = await import('./demo-scenarios.mjs');
  result.scenarios = await verifyDemoScenarios();
  const { runDemoWalkthrough } = await import('./demo-walkthrough.mjs');
  stage = 'prepare-test-database';
  await withTestEnvironment(
    async ({ ctx, state }) => {
      assertRuntimeTarget(state, target);
      assert.equal(ctx.projectId, target.projectId, 'DEMO_SEED_WRONG_TARGET');
      const database = new pg.Client({ connectionString: state.migrationUrl });
      const api = testApi(ctx, state, ctx.webPort, {
        SIGNALS_WORKER_ENABLED: 'true',
        MATERIALS_WORKER_ENABLED: 'true',
        HELP_WORKER_ENABLED: 'true',
        INVITATION_WORKER_ENABLED: 'false',
        PRACTICE_RUNNER_ENABLED: 'true',
      });
      await database.connect();
      try {
        const empty = (
          await database.query(
            'SELECT (SELECT count(*) FROM app.classes)::int AS classes,(SELECT count(*) FROM app.sources)::int AS sources',
          )
        ).rows[0];
        assert.deepEqual(
          empty,
          { classes: 0, sources: 0 },
          'DEMO_SEED_BASELINE',
        );
        stage = 'api';
        await api.start(ctx.apiUrl + '/health/ready');
        for (let pass = 1; pass <= 2; pass++) {
          stage = 'seed-' + pass;
          await seed(ctx);
          const receipts = await seedDemoMaterials(ctx, state);
          stage = 'inventory-' + pass;
          result.passes.push(await inventory(database, state, receipts));
        }
        assert.deepEqual(
          result.passes[1],
          result.passes[0],
          'DEMO_SEED_REPLAY_DIVERGED',
        );
        stage = 'walkthrough';
        result.walkthrough = await runDemoWalkthrough(ctx, state, evidenceDir);
        stage = 'cleanup';
      } finally {
        result.apiStartup = {
          probes: api.startupMeasurements,
          phases: startupPhaseTimings(api.output),
        };
        try {
          await api.stop();
        } finally {
          await database.end();
        }
      }
    },
    [],
    { submitVerification: true },
  );
  stage = 'verify-version';
  assert.deepEqual(
    await version(),
    result.version,
    'DEMO_SEED_CANDIDATE_CHANGED',
  );
  result.status = 'passed';
} catch (error) {
  result.status = 'failed';
  result.failure = {
    stage,
    code: /^(?:DEMO_SEED_[A-Z0-9_]+|LOCAL_DEMO_WALKTHROUGH_FAILED_[a-z-]+)$/.test(
      error.message,
    )
      ? error.message
      : 'DEMO_VERIFICATION_FAILED',
    ...(/^[0-9A-Z]{5}$/.test(error.code ?? '') ? { sqlState: error.code } : {}),
  };
  process.exitCode = 1;
} finally {
  result.completedAt = new Date().toISOString();
  await mkdir(evidenceDir, { recursive: true });
  await writeFile(
    join(evidenceDir, 'verification.json'),
    JSON.stringify(result, null, 2) + '\n',
    { mode: 0o600 },
  );
  await report('canonical-demo', result, 'imp-08-02');
  console.log(
    JSON.stringify({
      status: result.status,
      runId: id,
      stage,
      report: '.local/reports/imp-08-02/canonical-demo.json',
    }),
  );
}
