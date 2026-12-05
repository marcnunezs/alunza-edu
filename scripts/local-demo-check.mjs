import assert from 'node:assert/strict';
import { createHash, randomUUID } from 'node:crypto';
import { readFile, writeFile, mkdir, realpath } from 'node:fs/promises';
import { basename, dirname, join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { setTimeout as delay } from 'node:timers/promises';
import { createClient } from '@supabase/supabase-js';
import pg from 'pg';
import * as c from '@alunza/contracts';
import { evaluationProviderFingerprint } from '@alunza/ai';
import { root, run } from './local.mjs';
import {
  localDemoTarget,
  localDemoWorkspaceDirectory,
  localReproductionTarget,
  localReproductionWorkspaceDirectory,
  submitVerificationTarget,
  assertRuntimeTarget,
} from './local-target.mjs';
import {
  classes,
  exercises,
  organizationA,
  organizationB,
} from '../fixtures/demo/academic.mjs';
import { materials } from '../fixtures/demo/materials.mjs';
import { recoveryTarget } from './local-recovery-runtime.mjs';

const smokeTargets = [
  localDemoTarget,
  localReproductionTarget,
  submitVerificationTarget,
];
const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
const hash = (value) =>
  createHash('sha256')
    .update(
      typeof value === 'string' || Buffer.isBuffer(value)
        ? value
        : JSON.stringify(value),
    )
    .digest('hex');

export function parseDemoCheckArguments(args) {
  const reproduction = args[0] === '--profile' && args[1] === 'reproduction';
  const flags = reproduction ? args.slice(2) : args;
  assert.ok(
    flags.length === 0 || (flags.length === 1 && flags[0] === '--read-only'),
    'LOCAL_DEMO_INVALID_ARGUMENTS',
  );
  return {
    ...(reproduction ? { profile: 'reproduction' } : {}),
    readOnly: flags[0] === '--read-only',
  };
}

export function assertDemoCheckState(state, target = localDemoTarget) {
  assert.ok(smokeTargets.includes(target), 'LOCAL_DEMO_WRONG_TARGET');
  try {
    assertRuntimeTarget(state, target);
  } catch (cause) {
    throw new Error('LOCAL_DEMO_WRONG_TARGET', { cause });
  }
  assert.ok(
    typeof state.fixturePassword === 'string' &&
      state.fixturePassword.length > 0,
    'LOCAL_DEMO_CREDENTIALS_MISSING',
  );
}

export function assertRecoveryCheckState(state) {
  const target = recoveryTarget(state.projectId);
  const database = new URL(state.migrationUrl);
  assert.ok(
    state.authUrl === target.authUrl &&
      ['postgresql:', 'postgres:'].includes(database.protocol) &&
      database.hostname === '127.0.0.1' &&
      database.port === String(target.dbPort) &&
      database.pathname === '/postgres' &&
      !database.search &&
      !database.hash,
    'LOCAL_DEMO_WRONG_RECOVERY_TARGET',
  );
  for (const value of [state.fixturePassword, state.publishableKey])
    assert.ok(
      typeof value === 'string' && value.length > 0,
      'LOCAL_DEMO_CREDENTIALS_MISSING',
    );
  return target;
}

async function verifyDemoContainer(target) {
  // Inspect only running state and port bindings; Docker Config.Env contains
  // credentials and must never be included in a diagnostic or report.
  const result = await run('docker', [
    'inspect',
    '--format',
    '{"running":{{.State.Running}},"ports":{{json .NetworkSettings.Ports}}}',
    `supabase_db_${target.projectId}`,
  ]).catch((cause) => {
    throw new Error('LOCAL_DEMO_DATABASE_INSPECTION_FAILED', { cause });
  });
  const observed = JSON.parse(result.stdout);
  return inspectDemoBindings(observed, target);
}

export function inspectDemoBindings(observed, target = localDemoTarget) {
  assert.equal(observed.running, true, 'LOCAL_DEMO_DATABASE_NOT_RUNNING');
  const bindings = observed.ports['5432/tcp'] ?? [];
  const localAddresses = ['127.0.0.1', '0.0.0.0', '::1', '::'];
  if (!smokeTargets.includes(target)) {
    assert.ok(
      bindings.every(
        (binding) =>
          ['127.0.0.1', '::1'].includes(binding.HostIp) &&
          binding.HostPort === String(target.dbPort),
      ),
      'LOCAL_DEMO_RECOVERY_BINDING_NOT_PRIVATE',
    );
  }
  assert.ok(
    bindings.some(
      (binding) =>
        localAddresses.includes(binding.HostIp) &&
        binding.HostPort === String(target.dbPort),
    ),
    'LOCAL_DEMO_DATABASE_PORT_OWNER',
  );
  return {
    container: `supabase_db_${target.projectId}`,
    bindings: bindings
      .filter(
        (binding) =>
          localAddresses.includes(binding.HostIp) &&
          binding.HostPort === String(target.dbPort),
      )
      .map((binding) => ({
        hostIp: binding.HostIp,
        hostPort: binding.HostPort,
      })),
    wildcardBinding: bindings.some((binding) =>
      ['0.0.0.0', '::'].includes(binding.HostIp),
    ),
    firewallVerified: false,
  };
}

export function demoFailureCode(error) {
  return (
    /LOCAL_DEMO_[A-Z0-9_]+/.exec(String(error?.message))?.[0] ??
    (error?.code === 'ENOENT'
      ? 'LOCAL_DEMO_FILE_MISSING'
      : error instanceof SyntaxError
        ? 'LOCAL_DEMO_INVALID_JSON'
        : 'LOCAL_DEMO_CHECK_FAILED')
  );
}

export async function verifyPersistedDemoExport(
  request,
  snapshot,
  now = Date.now(),
) {
  const expiresAt = Date.parse(snapshot.exportExpiresAt);
  assert.ok(Number.isFinite(expiresAt), 'LOCAL_DEMO_EXPORT_EXPIRY_MISSING');
  const expired = expiresAt <= now;
  const endpoint = `/organizations/${organizationA}/audit-exports/${snapshot.exportId}`;
  if (expired) {
    const rejected = await request('admin', endpoint, {
      expected: [410],
      schema: c.errorResponseSchema,
    });
    assert.equal(
      rejected.error.code,
      'AUDIT_EXPORT_EXPIRED',
      'LOCAL_DEMO_EXPORT_EXPIRY_CODE',
    );
  } else {
    const metadata = (
      await request('admin', endpoint, { schema: c.auditExportResponseSchema })
    ).data;
    assert.equal(metadata.sha256, snapshot.exportDigest);
    assert.equal(metadata.expiresAt, snapshot.exportExpiresAt);
  }
  const audit = (
    await request(
      'admin',
      `/organizations/${organizationA}/audit-events?entityId=${snapshot.exportId}`,
      { schema: c.auditListResponseSchema },
    )
  ).data;
  assert.ok(
    audit.items.some(
      (event) =>
        event.entityId === snapshot.exportId &&
        event.action === 'AUDIT_EXPORT_GENERATED',
    ),
    'LOCAL_DEMO_EXPORT_AUDIT_MISSING',
  );
  return {
    state: expired ? 'expired-rejection-verified' : 'metadata-verified',
    expiresAt: snapshot.exportExpiresAt,
    durableAudit: true,
    renewed: false,
  };
}

export function validateDemoSnapshot(snapshot, target = localDemoTarget) {
  assert.ok(smokeTargets.includes(target), 'LOCAL_DEMO_SNAPSHOT_TARGET');
  assert.equal(snapshot.schemaVersion, 1, 'LOCAL_DEMO_SNAPSHOT_VERSION');
  assert.equal(
    snapshot.projectId,
    target.projectId,
    'LOCAL_DEMO_SNAPSHOT_TARGET',
  );
  assert.match(snapshot.runId, uuid);
  assert.equal(snapshot.classId, classes[0].id);
  assert.equal(snapshot.exerciseVersionId, exercises[0].versionId);
  for (const key of [
    'activityId',
    'assignmentId',
    'feedbackId',
    'helpRequestId',
    'chunkId',
    'signalId',
    'exportId',
  ])
    if (snapshot[key] !== undefined) assert.match(snapshot[key], uuid);
  for (const item of Object.values(snapshot.attempts ?? {}))
    assert.match(item.attemptId, uuid);
  for (const value of Object.values(snapshot.keys ?? {}))
    assert.match(value, uuid);
  for (const value of Object.values(snapshot.materials ?? {}))
    assert.match(value, uuid);
  return snapshot;
}

export function validateRestoredSnapshot(snapshot) {
  validateDemoSnapshot(snapshot);
  assert.equal(snapshot.completed, true, 'LOCAL_DEMO_SNAPSHOT_INCOMPLETE');
  const digested = /^[a-f0-9]{64}$/;
  const attemptNames = ['failed-1', 'failed-2', 'failed-3', 'success'];
  assert.deepEqual(Object.keys(snapshot.attempts).sort(), attemptNames);
  assert.equal(
    new Set(Object.values(snapshot.attempts).map((a) => a.attemptId)).size,
    4,
  );
  for (const name of attemptNames) {
    const attempt = snapshot.attempts[name];
    assert.match(attempt.digest, digested);
    assert.equal(
      attempt.diagnosis,
      name === 'success' ? 'SUCCESS' : 'FAILED_TEST',
    );
  }
  for (const key of [
    'activityId',
    'assignmentId',
    'feedbackId',
    'chunkId',
    'signalId',
    'exportId',
  ])
    assert.match(snapshot[key], uuid);
  for (const key of ['feedbackDigest', 'sourceDigest', 'exportDigest'])
    assert.match(snapshot[key], digested);
  return snapshot;
}

export function createDemoRequester(
  tokens,
  readOnly,
  fetcher = fetch,
  target = localDemoTarget,
) {
  if (!smokeTargets.includes(target)) {
    assert.equal(
      target.apiUrl,
      recoveryTarget(target.projectId).apiUrl,
      'LOCAL_DEMO_WRONG_RECOVERY_TARGET',
    );
    assert.equal(readOnly, true, 'LOCAL_DEMO_READ_ONLY_MUTATION');
  }
  return async function request(
    actor,
    path,
    {
      method = 'GET',
      body,
      form,
      key,
      revision,
      schema,
      expected = [200],
      binary = false,
      onStatus,
    } = {},
  ) {
    assert.ok(
      path.startsWith('/') &&
        !path.startsWith('//') &&
        !path.includes('..') &&
        !path.includes('\\'),
      'LOCAL_DEMO_INVALID_ROUTE',
    );
    assert.ok(
      ['GET', 'POST', 'PUT'].includes(method),
      'LOCAL_DEMO_INVALID_METHOD',
    );
    assert.ok(!readOnly || method === 'GET', 'LOCAL_DEMO_READ_ONLY_MUTATION');
    assert.ok(tokens.has(actor), 'LOCAL_DEMO_UNKNOWN_ACTOR');
    const response = await fetcher(`${target.apiUrl}/api/v1${path}`, {
      method,
      redirect: 'error',
      headers: {
        Authorization: `Bearer ${tokens.get(actor)}`,
        ...(body === undefined ? {} : { 'Content-Type': 'application/json' }),
        ...(key ? { 'Idempotency-Key': key } : {}),
        ...(revision === undefined ? {} : { 'If-Match': `"${revision}"` }),
      },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
      ...(form ? { body: form } : {}),
      signal: AbortSignal.timeout(45000),
    });
    if (!expected.includes(response.status)) {
      const payload = await response.json().catch(() => null);
      const error = new Error(`LOCAL_DEMO_HTTP_${response.status}`);
      error.demoDiagnostic = {
        method,
        path,
        status: response.status,
        apiCode: /^[A-Z][A-Z0-9_]{0,79}$/.test(payload?.error?.code ?? '')
          ? payload.error.code
          : null,
      };
      throw error;
    }
    assert.ok(
      response.headers.get('cache-control')?.includes('no-store'),
      'LOCAL_DEMO_CACHE_CONTROL',
    );
    onStatus?.(response.status);
    if (binary) return Buffer.from(await response.arrayBuffer());
    const payload = await response.json();
    if (schema) {
      const validation = schema.safeParse(payload);
      if (!validation.success) {
        const error = new Error('LOCAL_DEMO_RESPONSE_CONTRACT');
        error.demoDiagnostic = {
          method,
          path,
          status: response.status,
          invalidFields: validation.error.issues
            .map((issue) => issue.path.map(String).join('.'))
            .slice(0, 12),
        };
        throw error;
      }
    }
    return payload;
  };
}

async function poll(read, ready, timeout = 90000) {
  const deadline = Date.now() + timeout;
  do {
    const value = await read();
    if (ready(value)) return value;
    await delay(500);
  } while (Date.now() < deadline);
  throw new Error('LOCAL_DEMO_ASYNC_TIMEOUT');
}

async function canonicalCounts(state, recovery) {
  const database = new pg.Client({ connectionString: state.migrationUrl });
  await database.connect();
  try {
    await database.query('BEGIN READ ONLY');
    const value = (
      await database.query(`SELECT
      (SELECT count(*)::int FROM app.organizations) AS organizations,
      (SELECT count(*)::int FROM app.classes) AS classes,
      (SELECT count(*)::int FROM app.exercises) AS exercises`)
    ).rows[0];
    if (!recovery)
      assert.deepEqual(
        value,
        { organizations: 2, classes: 3, exercises: 10 },
        'LOCAL_DEMO_CANONICAL_COUNTS',
      );
    return value;
  } finally {
    await database.end();
  }
}

export function savedHelpProviders(receipts) {
  function providerFor(phase) {
    const providers = new Set();
    for (const receipt of receipts.filter((item) => item.phase === phase)) {
      if (receipt.provider === 'AZURE' || receipt.provider === 'TEST') {
        providers.add(receipt.provider);
        continue;
      }
      // Early unbound TEST calls stored UNSPECIFIED but retained their
      // phase-specific provider fingerprint. A model name alone is ambiguous.
      const profile = receipt.configuration;
      if (receipt.provider === 'UNSPECIFIED' && profile?.fingerprint) {
        try {
          if (
            profile.fingerprint ===
            evaluationProviderFingerprint({ phase, profile, provider: 'TEST' })
          ) {
            providers.add('TEST');
            continue;
          }
        } catch {
          // Incomplete historical configuration does not establish provenance.
        }
      }
      return 'UNVERIFIED';
    }
    return providers.size === 1 ? [...providers][0] : 'UNVERIFIED';
  }
  return {
    embeddings: providerFor('EMBEDDING'),
    generation: providerFor('GENERATION'),
  };
}

async function readSavedHelpProviders(state, feedbackId) {
  const database = new pg.Client({ connectionString: state.migrationUrl });
  await database.connect();
  try {
    await database.query('BEGIN READ ONLY');
    const receipts = await database.query(
      `SELECT receipt.phase, receipt.provider, receipt.configuration
      FROM app.feedbacks AS feedback
      JOIN app_private.ai_call_receipts AS receipt ON receipt.help_request_id = feedback.request_id
      WHERE feedback.id = $1 AND receipt.phase IN ('EMBEDDING', 'GENERATION')
        AND receipt.state = 'COMPLETED' AND receipt.result IS NOT NULL`,
      [feedbackId],
    );
    return savedHelpProviders(receipts.rows);
  } finally {
    await database.end();
  }
}

export function runLocalDemoCheck({ readOnly = false, profile = 'demo' } = {}) {
  assert.ok(
    ['demo', 'reproduction'].includes(profile),
    'LOCAL_DEMO_WRONG_TARGET',
  );
  return checkDemoHistory(
    readOnly,
    profile === 'reproduction' ? localReproductionTarget : localDemoTarget,
  );
}

export function runRestoredDemoCheck({ state, snapshot }) {
  const target = assertRecoveryCheckState(state);
  validateRestoredSnapshot(snapshot);
  return checkDemoHistory(true, target, { state, snapshot });
}

// Only the disposable dataset verifier calls this route. It always records a
// fresh walkthrough and its permission variant in the caller's run directory.
export async function runDisposableDemoHistory(
  state,
  directory,
  verifyVariant,
) {
  assertDemoCheckState(state, submitVerificationTarget);
  assert.equal(dirname(directory), join(root, '.local/evidence/imp-08-02'));
  assert.match(basename(directory), uuid);
  assert.equal(
    await realpath(directory),
    directory,
    'LOCAL_DEMO_EVIDENCE_LINK',
  );
  return checkDemoHistory(false, submitVerificationTarget, undefined, {
    state,
    directory,
    verifyVariant,
  });
}

async function checkDemoHistory(readOnly, target, recovery, disposable) {
  const reproduction = target === localReproductionTarget;
  const directory =
    disposable?.directory ??
    join(
      root,
      '.local/evidence',
      reproduction ? 'local-reproduction' : 'local-demo',
    );
  const snapshotPath = join(directory, 'three-role-snapshot.json');
  const workspace = reproduction
    ? localReproductionWorkspaceDirectory
    : localDemoWorkspaceDirectory;
  let state, actors;
  const tokens = new Map();
  const report = {
    schemaVersion: 1,
    projectId: target.projectId,
    ...(recovery
      ? {
          sourceProjectId: localDemoTarget.projectId,
          apiOrigin: target.apiUrl,
          authOrigin: target.authUrl,
        }
      : {}),
    mode: readOnly ? 'read-only' : 'create-or-resume',
    startedAt: new Date().toISOString(),
    status: 'running',
    step: 'preflight-state',
    checks: [],
    providers: {
      auth: 'local-real',
      database: 'local-real',
      runner: 'Docker',
      embeddings: 'UNVERIFIED',
      generation: 'UNVERIFIED',
    },
    limits: [
      'HTTP smoke; no browser or remote acceptance',
      'Read-only refreshes Auth sessions but issues no domain mutation requests',
      'AI provider labels describe completed query embedding and generation receipts for the saved feedback. A read-only check requests no new help.',
    ],
  };
  let snapshot;
  const save = async () => {
    assert.ok(!recovery, 'LOCAL_DEMO_READ_ONLY_MUTATION');
    validateDemoSnapshot(snapshot, target);
    await writeFile(snapshotPath, JSON.stringify(snapshot, null, 2) + '\n', {
      mode: 0o600,
    });
  };
  const keyFor = async (name) => {
    if (!snapshot.keys[name]) {
      snapshot.keys[name] = randomUUID();
      await save();
    }
    return snapshot.keys[name];
  };
  const check = (name) => report.checks.push(name);
  if (!recovery) await mkdir(directory, { recursive: true });
  try {
    if (disposable) state = disposable.state;
    else if (recovery) state = recovery.state;
    else {
      state = JSON.parse(
        await readFile(join(root, workspace, '.local/runtime.json'), 'utf8'),
      );
      assertDemoCheckState(state, target);
    }
    report.step = 'preflight-container';
    report.databaseExposure = await verifyDemoContainer(target);
    if (report.databaseExposure.wildcardBinding)
      report.limits.push(
        'Docker publishes the demo database on wildcard interfaces; this check uses loopback and does not verify host firewall restrictions.',
      );
    const identities = JSON.parse(
      await readFile(join(root, 'fixtures/foundation/identity.json'), 'utf8'),
    );
    actors = {
      admin: identities.users[0],
      teacher: identities.users[1],
      student: identities.users[2],
      teacherB: identities.users[4],
    };
    report.step = 'snapshot';
    try {
      snapshot = recovery
        ? recovery.snapshot
        : validateDemoSnapshot(
            JSON.parse(await readFile(snapshotPath, 'utf8')),
            target,
          );
      assert.ok(!disposable, 'LOCAL_DEMO_DISPOSABLE_SNAPSHOT_EXISTS');
    } catch (error) {
      if (error.code !== 'ENOENT') throw error;
      assert.ok(!readOnly, 'LOCAL_DEMO_SNAPSHOT_REQUIRED');
      snapshot = {
        schemaVersion: 1,
        projectId: target.projectId,
        runId: randomUUID(),
        classId: classes[0].id,
        exerciseVersionId: exercises[0].versionId,
        keys: {},
        attempts: {},
        runs: {},
        materials: {},
        completed: false,
      };
      await save();
    }
    if (readOnly)
      assert.equal(snapshot.completed, true, 'LOCAL_DEMO_SNAPSHOT_INCOMPLETE');
    // A completed default invocation also becomes observational, preventing a
    // second story or a new generation merely because the command was repeated.
    const observeOnly = readOnly || snapshot.completed;
    report.mode = observeOnly ? 'read-only' : 'create-or-resume';
    report.step = 'login';
    for (const [name, account] of Object.entries(actors)) {
      const auth = createClient(state.authUrl, state.publishableKey, {
        auth: { persistSession: false, autoRefreshToken: false },
      });
      const login = await auth.auth.signInWithPassword({
        email: account.email,
        password: state.fixturePassword,
      });
      assert.ok(!login.error && login.data.session, 'LOCAL_DEMO_LOGIN_FAILED');
      tokens.set(name, login.data.session.access_token);
    }
    const request = createDemoRequester(tokens, observeOnly, fetch, target);
    for (const actor of ['admin', 'teacher', 'student']) {
      const me = (await request(actor, '/me', { schema: c.meResponseSchema }))
        .data;
      assert.equal(me.id, actors[actor].id);
      assert.ok(
        me.memberships.some(
          (m) =>
            m.organizationId === organizationA && m.role === actors[actor].role,
        ),
      );
    }
    check('three-roles-authenticated');
    report.step = 'canonical-counts';
    report.canonicalCounts = await canonicalCounts(state, recovery);
    check(
      recovery
        ? 'restored-organizations-classes-exercises-counted'
        : 'canonical-organizations-classes-exercises-preserved',
    );
    const detailPath = `/classes/${snapshot.classId}/students/${actors.student.id}`;
    if (!observeOnly) {
      report.step = 'teacher-publication';
      if (!snapshot.activityId) {
        const draft = (
          await request('teacher', `/classes/${snapshot.classId}/activities`, {
            method: 'POST',
            key: await keyFor('activity'),
            expected: [201],
            schema: c.activityResponseSchema,
            body: {
              title: 'Recorrido local · tres roles',
              instructions:
                'Práctica ficticia de validación local: ejecutar, enviar, consultar ayuda y reintentar.',
              type: 'FORMATIVE',
              opensAt: null,
              closesAt: null,
              exercises: [
                {
                  exerciseVersionId: snapshot.exerciseVersionId,
                  position: 0,
                  required: true,
                },
              ],
            },
          })
        ).data;
        snapshot.activityId = draft.id;
        snapshot.assignmentId = draft.exercises[0].id;
        await save();
      }
      let activity = (
        await request('teacher', `/activities/${snapshot.activityId}`, {
          schema: c.activityResponseSchema,
        })
      ).data;
      if (activity.state === 'DRAFT')
        activity = (
          await request('teacher', `/activities/${activity.id}/publish`, {
            method: 'POST',
            key: await keyFor('publish'),
            revision: activity.revision,
            body: {},
            schema: c.activityResponseSchema,
          })
        ).data;
      assert.equal(activity.state, 'PUBLISHED');
      check('teacher-published-canonical-exercise');
      report.step = 'canonical-materials';
      for (const doc of materials) {
        const actor =
          classes.find((entry) => entry.id === doc.classId).organizationId ===
          organizationA
            ? 'teacher'
            : 'teacherB';
        if (!snapshot.materials[doc.key]) {
          const existing = (
            await request(actor, `/classes/${doc.classId}/sources`, {
              schema: c.materialSourceListResponseSchema,
            })
          ).data.find(
            (source) => source.title === doc.title && source.state === 'ACTIVE',
          );
          if (existing) snapshot.materials[doc.key] = existing.id;
          else {
            const form = new globalThis.FormData();
            form.set('title', doc.title);
            form.set(
              'file',
              new globalThis.Blob([await readFile(doc.filePath)]),
              doc.fileName,
            );
            const upload = (
              await request(actor, `/classes/${doc.classId}/sources`, {
                method: 'POST',
                form,
                key: await keyFor(`material-${doc.key}`),
                expected: [202],
                schema: c.materialOperationResponseSchema,
              })
            ).data;
            snapshot.materials[doc.key] = upload.source.id;
          }
          await save();
        }
        await poll(
          () =>
            request(actor, `/sources/${snapshot.materials[doc.key]}`, {
              schema: c.materialSourceResponseSchema,
            }),
          (result) => {
            assert.notEqual(
              result.data.latestJob?.state,
              'FAILED',
              'LOCAL_DEMO_MATERIAL_FAILED',
            );
            return result.data.availability === 'READY';
          },
        );
      }
      check('six-canonical-materials-ready');
      const practicePath = `/activities/${snapshot.activityId}/exercises/${snapshot.assignmentId}`;
      report.step = 'student-run';
      for (const [name, code, diagnosis] of [
        ['correct', exercises[0].referenceSolution, 'SUCCESS'],
        ['incorrect', exercises[0].incorrectSolution, 'FAILED_TEST'],
        ['timeout', 'module.exports.solve=()=>{while(true){}};', 'TIMEOUT'],
      ]) {
        if (!snapshot.runs[name]) {
          const result = (
            await request('student', `${practicePath}/executions`, {
              method: 'POST',
              key: await keyFor(`run-${name}`),
              body: { code, exerciseVersionId: snapshot.exerciseVersionId },
              expected: [201],
              schema: c.runExecutionResponseSchema,
            })
          ).data;
          assert.equal(result.technicalResult.diagnosisCode, diagnosis);
          snapshot.runs[name] = { executionId: result.executionId, diagnosis };
          await save();
        }
      }
      check('run-success-failed-test-timeout');
      report.step = 'repeated-error-rule';
      let rule = (
        await request(
          'admin',
          `/organizations/${organizationA}/signal-rules/effective`,
          { schema: c.signalRuleEffectiveResponseSchema },
        )
      ).data.rules.find((r) => r.type === 'REPEATED_ERROR').ruleVersion;
      if (!rule) {
        rule = (
          await request(
            'admin',
            `/organizations/${organizationA}/signal-rules`,
            {
              method: 'POST',
              key: await keyFor('rule'),
              expected: [201],
              schema: c.signalRuleVersionResponseSchema,
              body: {
                type: 'REPEATED_ERROR',
                schemaVersion: 1,
                algorithmVersion: 'DEC005_V1',
                parameters: {
                  repeatedErrorAttempts: 3,
                  repeatedErrorWindowDays: 14,
                },
              },
            },
          )
        ).data;
        rule = (
          await request('admin', `/signal-rules/${rule.id}/activate`, {
            method: 'POST',
            key: await keyFor('activate-rule'),
            body: { expectedCurrentVersionId: null },
            schema: c.signalRuleVersionResponseSchema,
          })
        ).data;
      }
      assert.deepEqual(
        rule.parameters,
        { repeatedErrorAttempts: 3, repeatedErrorWindowDays: 14 },
        'LOCAL_DEMO_EXISTING_RULE_DIFFERS',
      );
      report.step = 'student-failed-attempts';
      for (let index = 1; index <= 3; index++) {
        const name = `failed-${index}`;
        if (!snapshot.attempts[name]) {
          const result = (
            await request('student', `${practicePath}/attempts`, {
              method: 'POST',
              key: await keyFor(name),
              body: {
                code: exercises[0].incorrectSolution,
                exerciseVersionId: snapshot.exerciseVersionId,
              },
              expected: [201],
              schema: c.attemptResponseSchema,
            })
          ).data;
          assert.equal(result.technicalResult.diagnosisCode, 'FAILED_TEST');
          snapshot.attempts[name] = {
            attemptId: result.attemptId,
            diagnosis: 'FAILED_TEST',
            digest: hash(result),
          };
          await save();
        }
      }
      check('three-failed-attempts-persisted');
      report.step = 'student-help';
      if (!snapshot.helpRequestId) {
        const result = (
          await request(
            'student',
            `/attempts/${snapshot.attempts['failed-3'].attemptId}/feedback-requests`,
            {
              method: 'POST',
              key: await keyFor('help'),
              expected: [202],
              body: { kind: 'HINT', hintLevel: 1 },
              schema: c.helpRequestResponseSchema,
            },
          )
        ).data;
        snapshot.helpRequestId = result.id;
        await save();
      }
      const prepared = (
        await poll(
          () =>
            request('student', `/feedback-requests/${snapshot.helpRequestId}`, {
              schema: c.helpRequestResponseSchema,
            }),
          (result) => {
            assert.notEqual(
              result.data.state,
              'FAILED',
              'LOCAL_DEMO_HELP_FAILED',
            );
            return Boolean(result.data.feedbackId);
          },
        )
      ).data;
      const feedback = (
        await request('student', `/feedback/${prepared.feedbackId}`, {
          schema: c.helpFeedbackResponseSchema,
        })
      ).data;
      assert.equal(
        feedback.help.status,
        'SUPPORTED',
        'LOCAL_DEMO_HELP_NOT_SUPPORTED',
      );
      assert.equal(feedback.help.diagnosis_code, 'FAILED_TEST');
      const viewed = (
        await request('student', `/feedback/${feedback.id}/viewed`, {
          method: 'POST',
          body: { presentationToken: feedback.presentationToken },
          schema: c.helpFeedbackResponseSchema,
        })
      ).data;
      snapshot.feedbackId = viewed.id;
      snapshot.feedbackDigest = hash(viewed.help);
      const reference = feedback.help.source_refs[0];
      snapshot.chunkId = reference.chunk_id;
      const bytes = await request(
        'student',
        `/feedback/${feedback.id}/sources/${snapshot.chunkId}/content`,
        { binary: true },
      );
      assert.ok(bytes.length > 0);
      snapshot.sourceDigest = hash(bytes);
      await save();
      check('supported-help-read-and-original-source-downloaded');
      report.step = 'teacher-signal-review';
      if (!snapshot.signalId) {
        const result = await poll(
          () =>
            request(
              'teacher',
              `/classes/${snapshot.classId}/signals?activityId=${snapshot.activityId}&type=REPEATED_ERROR&state=ALL`,
              { schema: c.dashboardSignalsResponseSchema },
            ),
          (r) =>
            r.data.data.some(
              (signal) => signal.studentId === actors.student.id,
            ),
        );
        snapshot.signalId = result.data.data.find(
          (signal) => signal.studentId === actors.student.id,
        ).id;
        await save();
      }
      const reviewed = (
        await request('teacher', `/signals/${snapshot.signalId}/review`, {
          method: 'PUT',
          body: {},
        })
      ).data;
      assert.equal(reviewed.reviewedBy, actors.teacher.id);
      assert.ok(reviewed.reviewedAt);
      snapshot.reviewedAt = reviewed.reviewedAt;
      await save();
      check('real-repeated-error-signal-reviewed-by-teacher');
      report.step = 'student-successful-retry';
      if (!snapshot.attempts.success) {
        const result = (
          await request('student', `${practicePath}/attempts`, {
            method: 'POST',
            key: await keyFor('success'),
            body: {
              code: exercises[0].referenceSolution,
              exerciseVersionId: snapshot.exerciseVersionId,
            },
            expected: [201],
            schema: c.attemptResponseSchema,
          })
        ).data;
        assert.equal(result.technicalResult.diagnosisCode, 'SUCCESS');
        assert.equal(result.technicalResult.allRequiredPassed, true);
        snapshot.attempts.success = {
          attemptId: result.attemptId,
          diagnosis: 'SUCCESS',
          digest: hash(result),
        };
        await save();
      }
      report.step = 'admin-audit-export';
      if (!snapshot.exportId) {
        if (!snapshot.exportAsOf) {
          snapshot.exportAsOf = new Date().toISOString();
          await save();
        }
        const metadata = (
          await request(
            'admin',
            `/organizations/${organizationA}/audit-exports`,
            {
              method: 'POST',
              key: await keyFor('export'),
              expected: [201],
              body: { asOf: snapshot.exportAsOf, entityId: snapshot.signalId },
              schema: c.auditExportResponseSchema,
            },
          )
        ).data;
        snapshot.exportId = metadata.exportId;
        snapshot.exportDigest = metadata.sha256;
        snapshot.exportRows = metadata.rowCount;
        snapshot.exportExpiresAt = metadata.expiresAt;
        await save();
      }
      const csv = await request(
        'admin',
        `/organizations/${organizationA}/audit-exports/${snapshot.exportId}/content`,
        { binary: true },
      );
      assert.equal(hash(csv), snapshot.exportDigest);
      assert.ok(snapshot.exportRows > 0, 'LOCAL_DEMO_AUDIT_EMPTY');
      check('admin-downloaded-reviewed-signal-audit-csv');
    }
    report.step = 'persisted-history';
    for (const item of Object.values(snapshot.attempts)) {
      const attempt = (
        await request('student', `/attempts/${item.attemptId}`, {
          schema: c.attemptResponseSchema,
        })
      ).data;
      assert.equal(hash(attempt), item.digest, 'LOCAL_DEMO_ATTEMPT_CHANGED');
      const teacher = (
        await request('teacher', `${detailPath}/attempts/${item.attemptId}`, {
          schema: c.studentDetailAttemptResponseSchema,
        })
      ).data;
      assert.equal(
        teacher.attempt.technicalResult.diagnosisCode,
        item.diagnosis,
      );
    }
    check('student-and-teacher-read-same-four-persisted-attempts');
    const teacherHelp = (
      await request(
        'teacher',
        `${detailPath}/feedback/${snapshot.feedbackId}`,
        { schema: c.studentDetailFeedbackResponseSchema },
      )
    ).data;
    assert.equal(
      hash(teacherHelp.feedback.help),
      snapshot.feedbackDigest,
      'LOCAL_DEMO_HELP_CHANGED',
    );
    Object.assign(
      report.providers,
      await readSavedHelpProviders(state, snapshot.feedbackId),
    );
    const original = await request(
      'teacher',
      `${detailPath}/feedback/${snapshot.feedbackId}/sources/${snapshot.chunkId}/content`,
      { binary: true },
    );
    assert.equal(
      hash(original),
      snapshot.sourceDigest,
      'LOCAL_DEMO_SOURCE_CHANGED',
    );
    const signal = (
      await request(
        'teacher',
        `/classes/${snapshot.classId}/signals/${snapshot.signalId}`,
        { schema: c.dashboardSignalDetailResponseSchema },
      )
    ).data.signal;
    assert.equal(signal.state, 'REVIEWED');
    assert.equal(signal.reviewedBy, actors.teacher.id);
    assert.equal(signal.reviewedAt, snapshot.reviewedAt);
    check('help-original-source-and-teacher-review-persisted');
    report.step = 'progress-and-governance';
    const progress = (
      await request(
        'student',
        `/me/progress?classId=${snapshot.classId}&activityId=${snapshot.activityId}`,
        { schema: c.studentProgressResponseSchema },
      )
    ).data;
    assert.equal(progress.summary.completed, 1);
    assert.equal(progress.summary.required, 1);
    assert.deepEqual(progress.summary.basisAttemptIds, [
      snapshot.attempts.success.attemptId,
    ]);
    await request(
      'teacher',
      `${detailPath}/progress?activityId=${snapshot.activityId}`,
      { schema: c.studentDetailProgressResponseSchema },
    );
    const bank = (
      await request('admin', `/organizations/${organizationA}/exercise-bank`, {
        schema: c.exerciseBankListResponseSchema,
      })
    ).data;
    assert.ok(
      bank.items.some(
        (item) =>
          item.id === exercises[0].id || item.exerciseId === exercises[0].id,
      ),
    );
    const reviewAudit = await request(
      'admin',
      `/organizations/${organizationA}/audit-events?entityId=${snapshot.signalId}`,
      { schema: c.auditListResponseSchema },
    );
    assert.ok(
      reviewAudit.data.items.some(
        (entry) =>
          entry.action === 'SIGNAL_REVIEWED' &&
          entry.actorId === actors.teacher.id &&
          entry.entityId === snapshot.signalId,
      ),
      'LOCAL_DEMO_SIGNAL_AUDIT_MISSING',
    );
    report.export = await verifyPersistedDemoExport(request, snapshot);
    check('progress-one-of-one-bank-and-durable-export-audit');
    report.step = 'permission-denials';
    const denials = [];
    for (const [actor, path] of [
      ['student', `/organizations/${organizationA}/exercise-bank`],
      ['admin', `${detailPath}/progress`],
      ['teacher', `/classes/${classes[2].id}/dashboard`],
      ['student', `/organizations/${organizationB}`],
      ...(recovery
        ? [
            [
              'teacherB',
              `${detailPath}/feedback/${snapshot.feedbackId}/sources/${snapshot.chunkId}/content`,
            ],
          ]
        : []),
    ]) {
      const denied = await request(actor, path, {
        expected: [403, 404],
        schema: c.errorResponseSchema,
        onStatus: (status) => denials.push({ actor, path, status }),
      });
      assert.equal(denied.data, undefined);
    }
    check('student-admin-teacher-and-cross-organization-denials');
    if (recovery || disposable) report.denials = denials;
    if (disposable) {
      report.step = 'disposable-variant';
      report.variant = await disposable.verifyVariant(request, snapshot);
    }
    assert.deepEqual(
      await canonicalCounts(state, recovery),
      report.canonicalCounts,
    );
    if (!observeOnly) {
      snapshot.completed = true;
      snapshot.completedAt = new Date().toISOString();
      await save();
    }
    report.status = 'passed';
    report.step = 'complete';
    report.runId = snapshot.runId;
    report.persisted = {
      activityId: snapshot.activityId,
      attempts: Object.values(snapshot.attempts).map((item) => item.attemptId),
      feedbackId: snapshot.feedbackId,
      signalId: snapshot.signalId,
      exportId: snapshot.exportId,
    };
  } catch (error) {
    report.status = 'failed';
    report.error = demoFailureCode(error);
    if (error.demoDiagnostic) report.failure = error.demoDiagnostic;
    else if (error.code === 'ERR_ASSERTION') {
      const safeScalar = (value) =>
        typeof value === 'number' ||
        typeof value === 'boolean' ||
        value === null ||
        (typeof value === 'string' && /^[a-zA-Z0-9_-]{1,80}$/.test(value));
      report.failure = {
        kind: 'assertion',
        operator: error.operator,
        ...(safeScalar(error.expected) ? { expected: error.expected } : {}),
        ...(safeScalar(error.actual) ? { actual: error.actual } : {}),
      };
    }
  } finally {
    report.finishedAt = new Date().toISOString();
    if (!recovery) {
      await writeFile(
        join(
          directory,
          `three-role-${report.mode === 'read-only' ? 'read-only' : 'smoke'}-${Date.now()}.json`,
        ),
        JSON.stringify(report, null, 2) + '\n',
        { mode: 0o600 },
      );
      await writeFile(
        join(directory, 'three-role-latest.json'),
        JSON.stringify(report, null, 2) + '\n',
        { mode: 0o600 },
      );
    }
  }
  return report;
}

if (
  process.argv[1] &&
  import.meta.url === pathToFileURL(resolve(process.argv[1])).href
) {
  try {
    const result = await runLocalDemoCheck(
      parseDemoCheckArguments(process.argv.slice(2)),
    );
    console.log(
      JSON.stringify({
        status: result.status,
        step: result.step,
        checks: result.checks.length,
        error: result.error ?? null,
      }),
    );
    if (result.status !== 'passed') process.exitCode = 1;
  } catch (error) {
    console.error(
      JSON.stringify({
        status: 'failed',
        step: 'preflight',
        error: demoFailureCode(error),
      }),
    );
    process.exitCode = 1;
  }
}
