import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import {
  mkdir,
  mkdtemp,
  open,
  readFile,
  realpath,
  readdir,
  unlink,
  writeFile,
} from 'node:fs/promises';
import { basename, join, resolve } from 'node:path';
import { tmpdir } from 'node:os';
import { performance } from 'node:perf_hooks';
import { pathToFileURL } from 'node:url';
import { createClient } from '@supabase/supabase-js';
import pg from 'pg';
import {
  localSocketPath,
  resolveDockerEndpoint,
} from '../infra/runner/docker-engine.mjs';
import {
  apiEnvironment,
  context,
  down,
  portAvailable,
  readState,
  root,
  run,
  up,
} from './local.mjs';
import {
  assertRuntimeTarget,
  submitVerificationTarget as target,
  submitVerificationWorkspaceDirectory,
} from './local-target.mjs';
import { nodeService } from './test-environment.mjs';
import {
  buildReleases,
  hash,
  knownManifest,
  removePrivateBuild,
} from './local-rollback-release.mjs';
import { readCoverageCandidate } from './quality-coverage.mjs';
import { createRequire } from 'node:module';
import { parseArgs } from 'node:util';

const ctx = context(
  join(root, submitVerificationWorkspaceDirectory),
  'submit-verification',
);
const now = () => new Date().toISOString();
const report = {
  runId: randomUUID(),
  startedAt: now(),
  profile: target.projectId,
  stages: [],
};
const phase = (stage) => {
  report.stages.push({ stage, at: now() });
  console.log(stage);
};
const command = (args) => run('docker', args);

async function stoppedTarget() {
  const names = (await command(['ps', '-a', '--format', '{{.Names}}'])).stdout
    .trim()
    .split(/\r?\n/);
  assert.ok(
    !names.some((name) => name.endsWith('_' + target.projectId)),
    'ROLLBACK_TARGET_BUSY',
  );
  for (const port of [
    target.apiPort,
    target.webPort,
    target.dbPort,
    target.authPort,
    target.shadowPort,
    target.studioPort,
    target.mailPort,
  ])
    assert.ok(await portAvailable(port), 'ROLLBACK_PORT_BUSY');
  for (const role of ['db', 'storage']) {
    const name = 'supabase_' + role + '_' + target.projectId;
    const { stdout } = await command([
      'volume',
      'inspect',
      '--format',
      '{{.Name}} {{index .Labels "com.supabase.cli.project"}}',
      name,
    ]);
    assert.equal(
      stdout.trim(),
      name + ' ' + target.projectId,
      'ROLLBACK_VOLUME_OWNER',
    );
  }
}

async function databaseSnapshot(expectedMigrations, state) {
  const db = new pg.Client({
    connectionString: state.migrationUrl,
    connectionTimeoutMillis: 3000,
    statement_timeout: 6000,
  });
  await db.connect();
  try {
    await db.query(
      'BEGIN TRANSACTION ISOLATION LEVEL REPEATABLE READ READ ONLY',
    );
    const versions = (
      await db.query(
        'SELECT version FROM supabase_migrations.schema_migrations ORDER BY version',
      )
    ).rows.map((r) => r.version);
    assert.deepEqual(
      versions,
      expectedMigrations,
      'ROLLBACK_INCOMPATIBLE_SCHEMA',
    );
    const rows = (
      await db.query(
        "SELECT id, encode(sha256(convert_to(to_jsonb(a)::text,'UTF8')),'hex') AS digest FROM app.attempts a ORDER BY id",
      )
    ).rows;
    await db.query('COMMIT');
    return { versions, rows };
  } finally {
    await db.end();
  }
}

async function checkWeb(releases) {
  const page = await fetch(target.webUrl + '/acceso', {
    redirect: 'error',
    signal: AbortSignal.timeout(5000),
  });
  assert.equal(page.status, 200, 'ROLLBACK_WEB_PAGE');
  const body = await page.text();
  const asset = body.match(
    /(?:src|href)="(\/_next\/static\/[\w./-]+\.js)(?:\?[^"]*)?"/,
  )?.[1];
  assert.ok(asset && !asset.includes('..'), 'ROLLBACK_WEB_ASSET');
  const remote = await fetch(target.webUrl + asset, {
    redirect: 'error',
    signal: AbortSignal.timeout(5000),
  });
  assert.equal(remote.status, 200, 'ROLLBACK_WEB_ASSET');
  const assetHash = hash(Buffer.from(await remote.arrayBuffer()));
  assert.equal(
    assetHash,
    hash(await readFile(join(releases.webDist, asset.slice('/_next/'.length)))),
    'ROLLBACK_WEB_BUILD',
  );
  return {
    http: page.status,
    buildId: releases.receipt.buildId,
    asset,
    assetSha256: assetHash,
  };
}

async function exerciseRollback(checkout, releases, state, webEnv) {
  phase('baseline');
  const versions = releases.manifest.migrations
    .map((m) => basename(m.path).split('_')[0])
    .sort();
  const prior = await databaseSnapshot(versions, state);
  const contracts = createRequire(join(checkout, 'package.json'))(
    '@alunza/contracts',
  );
  const { activities, classes, exercises } = await import(
    pathToFileURL(join(checkout, 'fixtures/demo/academic.mjs')).href
  );
  const users = JSON.parse(
    await readFile(join(checkout, 'fixtures/foundation/identity.json'), 'utf8'),
  ).users;
  const tokens = {};
  for (const [actor, id] of [
    ['student', classes[0].studentIds[0]],
    ['foreign', classes[2].studentIds[0]],
  ]) {
    const client = createClient(state.authUrl, state.publishableKey, {
      auth: { persistSession: false, autoRefreshToken: false },
    });
    const auth = await client.auth.signInWithPassword({
      email: users.find((u) => u.id === id).email,
      password: state.fixturePassword,
    });
    assert.ok(!auth.error && auth.data.session, 'ROLLBACK_FIXTURE_LOGIN');
    tokens[actor] = auth.data.session.access_token;
  }
  const activity = activities.find(
    (item) => item.classId === classes[0].id && item.state === 'PUBLISHED',
  );
  const assignment = activity.exercises[0];
  const exercise = exercises.find(
    (item) => item.versionId === assignment.exerciseVersionId,
  );
  const submitPath =
    '/api/v1/activities/' +
    activity.id +
    '/exercises/' +
    assignment.id +
    '/attempts';
  let api, current;
  const request = async (
    path,
    { actor = 'student', status = 200, schema, body, key } = {},
  ) => {
    const response = await fetch(target.apiUrl + path, {
      method: body ? 'POST' : 'GET',
      redirect: 'error',
      signal: AbortSignal.timeout(45000),
      headers: {
        Authorization: 'Bearer ' + tokens[actor],
        ...(body
          ? { 'Content-Type': 'application/json', 'Idempotency-Key': key }
          : {}),
      },
      ...(body ? { body: JSON.stringify(body) } : {}),
    });
    assert.equal(response.status, status, 'ROLLBACK_HTTP_' + response.status);
    assert.equal(
      response.headers.get('x-release-id'),
      current,
      'ROLLBACK_HTTP_RELEASE',
    );
    const received = await response.json();
    const requestId = response.headers.get('x-request-id');
    assert.equal(received.requestId, requestId, 'ROLLBACK_HTTP_CORRELATION');
    if (schema)
      assert.ok(schema.safeParse(received).success, 'ROLLBACK_HTTP_CONTRACT');
    return { received, requestId, http: status, release: current };
  };
  const submit = async () => {
    const { received, ...meta } = await request(submitPath, {
      status: 201,
      body: {
        code: exercise.referenceSolution,
        exerciseVersionId: exercise.versionId,
      },
      key: randomUUID(),
      schema: contracts.attemptResponseSchema,
    });
    assert.equal(
      received.data.technicalResult.diagnosisCode,
      'SUCCESS',
      'ROLLBACK_WRITE',
    );
    return {
      data: received.data,
      receipt: {
        ...meta,
        attemptId: received.data.attemptId,
        executionId: received.data.executionId,
        diagnosis: 'SUCCESS',
      },
    };
  };
  const ready = async (dir, digest) => {
    current = digest.slice(0, 40);
    api = nodeService(
      [join(dir, 'main.js')],
      {
        ...apiEnvironment(ctx, state),
        DOCKER_HOST: process.env.DOCKER_HOST,
        RELEASE_ID: current,
        MATERIALS_WORKER_ENABLED: 'false',
        HELP_WORKER_ENABLED: 'false',
        INVITATION_WORKER_ENABLED: 'false',
        SIGNALS_WORKER_ENABLED: 'false',
      },
      checkout,
    );
    await api.start(target.apiUrl + '/health/ready');
    const res = await fetch(target.apiUrl + '/health/ready', {
      signal: AbortSignal.timeout(3000),
    });
    assert.equal(res.status, 200, 'ROLLBACK_READINESS');
    assert.equal(
      res.headers.get('x-release-id'),
      current,
      'ROLLBACK_SERVED_BUILD',
    );
    return {
      http: res.status,
      release: current,
      requestId: res.headers.get('x-request-id'),
      at: now(),
    };
  };
  const web = nodeService(
    [
      releases.next,
      'start',
      '--hostname',
      '127.0.0.1',
      '--port',
      String(target.webPort),
    ],
    webEnv,
    releases.web,
  );
  try {
    report.baseline = {
      attempts: prior.rows.length,
      attemptRowsSha256: hash(JSON.stringify(prior.rows)),
      migrations: versions.length,
      latestMigration: versions.at(-1),
    };
    report.baseline.api = await ready(
      releases.good,
      releases.receipt.goodDigest,
    );
    await web.start(target.webUrl + '/acceso');
    report.baseline.web = await checkWeb(releases);
    await api.stop();
    phase('faulty-revision');
    report.faulty = {
      api: await ready(releases.bad, releases.receipt.badDigest),
    };
    const written = await submit();
    report.faulty.write = written.receipt;
    const path = '/api/v1/attempts/' + written.data.attemptId;
    const failure = await request(path, { status: 503 });
    assert.equal(
      failure.received.error?.code,
      'LAB_DETAIL_UNAVAILABLE',
      'ROLLBACK_FAULT_NOT_OBSERVED',
    );
    report.faulty.failure = {
      http: 503,
      code: failure.received.error.code,
      requestId: failure.requestId,
      release: current,
      at: now(),
    };
    phase('rollback');
    const timer = performance.now();
    await api.stop();
    report.rollback = {
      api: await ready(releases.good, releases.receipt.goodDigest),
      readyMs: Math.round(performance.now() - timer),
    };
    const observed = await request(path, {
      schema: contracts.attemptResponseSchema,
    });
    assert.deepEqual(
      observed.received.data,
      written.data,
      'ROLLBACK_LOST_WRITE',
    );
    report.rollback.read = {
      http: 200,
      requestId: observed.requestId,
      attemptId: written.data.attemptId,
    };
    const denied = await request(path, {
      actor: 'foreign',
      status: 404,
      schema: contracts.errorResponseSchema,
    });
    report.rollback.foreignDenied = {
      http: 404,
      code: denied.received.error.code,
      requestId: denied.requestId,
    };
    const after = await submit();
    report.rollback.write = after.receipt;
    const final = await databaseSnapshot(versions, state);
    const added = new Set([written.data.attemptId, after.data.attemptId]);
    assert.equal(added.size, 2, 'ROLLBACK_WRITE_IDS');
    assert.deepEqual(
      final.rows.filter((row) => !added.has(row.id)),
      prior.rows,
      'ROLLBACK_HISTORY_CHANGED',
    );
    assert.equal(
      final.rows.length,
      prior.rows.length + 2,
      'ROLLBACK_WRITE_COUNT',
    );
    report.rollback.web = await checkWeb(releases);
    assert.deepEqual(
      report.rollback.web,
      report.baseline.web,
      'ROLLBACK_WEB_CHANGED',
    );
    report.rollback.attempts = final.rows.length;
    report.rollback.samplesVerifiedMs = Math.round(performance.now() - timer);
  } finally {
    const stopped = await Promise.allSettled([web.stop(), api?.stop()]);
    assert.ok(
      stopped.every((item) => item.status === 'fulfilled'),
      'ROLLBACK_CHILD_STOP',
    );
  }
}

async function main() {
  const { values } = parseArgs({
    options: {
      candidate: { type: 'string' },
      expect: { type: 'string' },
    },
  });
  assert.equal(
    values.candidate !== undefined,
    values.expect !== undefined,
    'ROLLBACK_ARGUMENTS',
  );
  const label = values.candidate ?? 'imp-08-03-operacion-local-20261130';
  const expected = values.expect ?? knownManifest;
  assert.match(label, /^[a-z0-9][a-z0-9-]{0,95}$/, 'ROLLBACK_CANDIDATE_LABEL');
  assert.match(expected, /^[0-9a-f]{64}$/, 'ROLLBACK_MANIFEST_DIGEST');
  const candidate = join(root, '.local/candidates', label);
  const endpoint = await resolveDockerEndpoint(command);
  localSocketPath(endpoint);
  // This is a dedicated CLI process. Docker CLI, Supabase and its children
  // must keep using the same local daemon after the offline build finishes.
  for (const key of [
    'DOCKER_CONTEXT',
    'DOCKER_TLS',
    'DOCKER_TLS_VERIFY',
    'DOCKER_CERT_PATH',
  ])
    delete process.env[key];
  process.env.DOCKER_HOST = endpoint;
  for (const path of [
    ctx.projectDir,
    ctx.statePath,
    join(ctx.projectDir, 'supabase/config.toml'),
  ])
    assert.equal(
      resolve(await realpath(path)),
      resolve(path),
      'ROLLBACK_RUNTIME_PATH',
    );
  const state = await readState(ctx);
  assertRuntimeTarget(state, target);
  const lockPath = join(root, '.local/submit-verification.lock');
  const lock = await open(lockPath, 'wx', 0o600);
  let scratch;
  try {
    await lock.writeFile(String(process.pid));
    phase('preflight');
    await stoppedTarget();
    scratch = await mkdtemp(join(await realpath(tmpdir()), 'alunza-rollback-'));
    await writeFile(join(scratch, '.rollback-owner'), report.runId, {
      flag: 'wx',
      mode: 0o600,
    });
    const checkout = join(scratch, 'source');
    report.scratch = basename(scratch);
    const webEnv = {
      ALUNZA_LOCAL_DEMO_BUILD: '1',
      NEXT_TELEMETRY_DISABLED: '1',
      NEXT_PUBLIC_API_BASE_URL: target.apiUrl,
      NEXT_PUBLIC_SUPABASE_URL: target.authUrl,
      NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY: state.publishableKey,
    };
    const releases = await buildReleases(
      candidate,
      checkout,
      webEnv,
      phase,
      expected,
    );
    report.revisions = releases.receipt;
    const migrationFiles = await readdir(
      join(ctx.projectDir, 'supabase/migrations'),
    );
    assert.deepEqual(
      migrationFiles.sort(),
      releases.manifest.migrations.map((m) => basename(m.path)).sort(),
      'ROLLBACK_MIGRATION_SET',
    );
    for (const m of releases.manifest.migrations)
      assert.equal(
        hash(await readFile(join(ctx.projectDir, m.path))),
        m.sha256,
        'ROLLBACK_MIGRATION_CHANGED',
      );
    await stoppedTarget();
    report.initialState = 'stopped-with-retained-volumes';
    phase('start-owned-target');
    try {
      await up(ctx);
      const active = await readState(ctx);
      assertRuntimeTarget(active, target);
      assert.equal(
        active.publishableKey,
        state.publishableKey,
        'ROLLBACK_RUNTIME_CHANGED',
      );
      await exerciseRollback(checkout, releases, active, webEnv);
    } finally {
      await down(ctx);
      await stoppedTarget();
      report.finalState = 'stopped-with-retained-volumes';
    }
  } finally {
    try {
      if (scratch) {
        await removePrivateBuild(scratch, report.runId);
        report.scratchRemoved = true;
      }
    } finally {
      await lock.close();
      assert.equal(
        await readFile(lockPath, 'utf8'),
        String(process.pid),
        'ROLLBACK_LOCK_LOST',
      );
      await unlink(lockPath);
    }
  }
}

try {
  report.operatorCandidate = await readCoverageCandidate();
  await main();
  assert.deepEqual(
    await readCoverageCandidate(),
    report.operatorCandidate,
    'ROLLBACK_OPERATOR_CHANGED',
  );
  report.status = 'passed';
} catch (error) {
  report.status = 'failed';
  report.error =
    /^ROLLBACK_[A-Z0-9_]+/.exec(error.message)?.[0] ??
    (error.code === 'EEXIST' ? 'ROLLBACK_BUSY' : 'ROLLBACK_STEP_FAILED');
  process.exitCode = 1;
} finally {
  report.finishedAt = now();
  const dir = join(root, '.local/evidence/imp-08-04', report.runId);
  await mkdir(dir, { recursive: true });
  await writeFile(
    join(dir, 'rollback.json'),
    JSON.stringify(report, null, 2) + '\n',
    { mode: 0o600, flag: 'wx' },
  );
  console.log(
    JSON.stringify({
      status: report.status,
      stage: report.stages.at(-1)?.stage,
      error: report.error,
      report: '.local/evidence/imp-08-04/' + report.runId + '/rollback.json',
    }),
  );
}
