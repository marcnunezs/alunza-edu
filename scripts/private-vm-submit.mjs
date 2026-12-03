import assert from 'node:assert/strict';
import { createHash, randomUUID } from 'node:crypto';
import {
  appendFile,
  mkdir,
  readFile,
  readdir,
  writeFile,
} from 'node:fs/promises';
import { request } from 'node:http';
import { performance } from 'node:perf_hooks';
import { isAbsolute, join } from 'node:path';
import { spawn } from 'node:child_process';
import { setTimeout as delay } from 'node:timers/promises';
import pg from 'pg';
import {
  attemptResponseSchema,
  errorResponseSchema,
  meResponseSchema,
} from '@alunza/contracts';
import { applicationUrl, readState, root, run } from './local.mjs';
import {
  ctx,
  profileDirectory,
} from '../tests/integration/private-vm-profile.mjs';
import { setupLinuxVmFixture } from '../tests/integration/linux-vm-fixture.mjs';
import { createLinuxVmObserver } from '../tests/integration/linux-vm-observer.mjs';
import {
  observeDatabaseClock,
  waitForStandbyWave,
} from '../tests/integration/private-vm-standby.mjs';
import { loginCanonicalActors } from '../tests/integration/docker-runtime-api.mjs';
import {
  assertDurable,
  canonicalHash,
  loginLinuxVmActors,
  validateHttpPayload,
} from '../tests/integration/linux-vm-api.mjs';

const [command, socketPath, hostId, previousId] = process.argv.slice(2);
const uuid = /^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/;
assert.equal(process.platform, 'linux');
assert.match(socketPath ?? '', /^\/(?:[a-zA-Z0-9_-]+\/)+[a-zA-Z0-9_.-]+$/);
assert.match(hostId ?? '', uuid);
if (previousId) assert.match(previousId, uuid);
const { candidate: historicalCandidate } = JSON.parse(
  await readFile(
    join(root, 'infra/preproduction/linux-vm-plan.example.json'),
    'utf8',
  ),
);
const dedicatedProfile =
  process.env.ALUNZA_VM_DEDICATED_PROFILE ?? 'dedicated-ssh-v1';
const compiledKitDescriptor = 'apps/api/dist/practice/dedicated-vm-kits.json';
assert.ok(
  [
    'dedicated-ssh-v1',
    'dedicated-ssh-fastboot-v1',
    'dedicated-ssh-standby-v1',
  ].includes(dedicatedProfile),
  'UNRECOGNIZED_DEDICATED_VM_PROFILE',
);
let candidate = historicalCandidate;
let kitDescriptorSha256 = null;
if (dedicatedProfile !== 'dedicated-ssh-v1') {
  const descriptor = await readFile(join(root, compiledKitDescriptor));
  kitDescriptorSha256 = createHash('sha256').update(descriptor).digest('hex');
  const kits = JSON.parse(descriptor);
  const kit = kits[dedicatedProfile];
  assert.match(kit.kitManifestSha256, /^[a-f0-9]{64}$/);
  assert.match(kit.guestSha256, /^[a-f0-9]{64}$/);
  assert.equal(
    kit.image,
    historicalCandidate.capsuleImageId,
    'UNEXPECTED_CAPSULE_IMAGE',
  );
  candidate = {
    ...historicalCandidate,
    kitManifestSha256: kit.kitManifestSha256,
    guestSha256: kit.guestSha256,
  };
}
const state = await readState(ctx);
const appUrl = applicationUrl(ctx, state);
const releaseId = (await run('git', ['rev-parse', 'HEAD'])).stdout.trim();
const env = {
  ENVIRONMENT: 'preproduction',
  HOST: '127.0.0.1',
  PORT: String(ctx.apiPort),
  RELEASE_ID: releaseId,
  APP_ORIGIN: ctx.webUrl,
  SUPABASE_URL: ctx.authUrl,
  SUPABASE_JWT_ISSUER: ctx.authUrl + '/auth/v1',
  SUPABASE_JWKS_URL: ctx.authUrl + '/auth/v1/.well-known/jwks.json',
  DATABASE_URL: appUrl,
  PRACTICE_VM_PREPRODUCTION_PROFILE: dedicatedProfile,
  PRACTICE_RUNNER_PROVIDER: 'local-vm',
  PRACTICE_RUNNER_ENABLED: command === 'serve-read' ? 'false' : 'true',
  PRACTICE_LOCAL_VM_SOCKET: socketPath,
  PRACTICE_LOCAL_VM_HOST_ID: hostId,
  PRACTICE_LOCAL_VM_IMAGE: candidate.capsuleImageId,
  PRACTICE_LOCAL_VM_GUEST_SHA256: candidate.guestSha256,
  PRACTICE_LOCAL_VM_KIT_MANIFEST_SHA256: candidate.kitManifestSha256,
};

async function inspectBroker(allowBusy = false) {
  const response = await new Promise((resolve, reject) => {
    const req = request(
      {
        socketPath,
        path: '/inspect',
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'Content-Length': 2 },
        signal: AbortSignal.timeout(8000),
      },
      (res) => {
        let text = '';
        res.setEncoding('utf8');
        res.on('data', (chunk) => {
          text += chunk;
        });
        res.on('error', reject);
        res.on('end', () => resolve({ status: res.statusCode, text }));
      },
    );
    req.on('error', reject);
    req.end('{}');
  });
  assert.equal(response.status, 200, 'BROKER_INSPECTION_UNAVAILABLE');
  const info = JSON.parse(response.text);
  assert.ok(
    info.available &&
      (info.capacity === 'READY' || (allowBusy && info.capacity === 'BUSY')) &&
      info.context.hostId === hostId &&
      info.context.kitManifestSha256 === candidate.kitManifestSha256 &&
      info.context.image === candidate.capsuleImageId &&
      info.context.guestSha256 === candidate.guestSha256,
    'BROKER_NOT_READY_OR_CHANGED',
  );
  return {
    capacity: info.capacity,
    hostId,
    generation: info.context.brokerGeneration,
  };
}

async function bundle() {
  const files = [];
  async function visit(dir) {
    for (const entry of await readdir(join(root, dir), {
      withFileTypes: true,
    })) {
      const path = dir + '/' + entry.name;
      if (entry.isDirectory()) await visit(path);
      else if (
        entry.isFile() &&
        (/\.[cm]?js$/.test(entry.name) || path === compiledKitDescriptor)
      )
        files.push(path);
    }
  }
  for (const name of [
    'apps/api',
    'packages/contracts',
    'packages/runner',
    'packages/ai',
  ])
    await visit(name + '/dist');
  const digest = createHash('sha256');
  for (const path of files.sort())
    digest
      .update(path + '\0')
      .update(await readFile(join(root, path)))
      .update('\0');
  return { files: files.length, sha256: digest.digest('hex') };
}

async function serve() {
  const token = await bundle();
  console.log('Nest ' + releaseId + ' ' + token.sha256 + ' ' + ctx.apiUrl);
  const api = spawn(process.execPath, [join(root, 'apps/api/dist/main.js')], {
    env,
    stdio: 'inherit',
  });
  for (const signal of ['SIGTERM', 'SIGINT'])
    process.once(signal, () => api.kill(signal));
  await writeFile(
    join(profileDirectory, 'nest-process.json'),
    JSON.stringify({
      pid: api.pid,
      instanceId: randomUUID(),
      startedAt: new Date().toISOString(),
      releaseId,
      dedicatedProfile,
      kitDescriptorSha256,
      bundleSha256: token.sha256,
      runnerEnabled: env.PRACTICE_RUNNER_ENABLED === 'true',
    }) + '\n',
    { mode: 0o600 },
  );
  process.exitCode = await new Promise((res) =>
    api.once('exit', (code) => res(code ?? 1)),
  );
}

function stats(rows) {
  const durations = rows.map((r) => r.durationMs).sort((a, b) => a - b);
  return {
    count: durations.length,
    p50Ms: durations.length
      ? durations[Math.ceil(durations.length * 0.5) - 1]
      : null,
    p95Ms: durations.length
      ? durations[Math.ceil(durations.length * 0.95) - 1]
      : null,
    maxMs: durations.at(-1) ?? null,
  };
}

async function cohortReport(id) {
  assert.match(id, uuid);
  const directory = join(profileDirectory, 'runs', id);
  const original = await readFile(join(directory, 'summary.json'));
  const report = JSON.parse(original);
  assert.equal(report.campaignId, id);
  if (report.status === 'failed') {
    const resolved = JSON.parse(
      await readFile(join(directory, 'reconciliation.json'), 'utf8'),
    );
    assert.equal(resolved.status, 'fully-accounted');
    assert.equal(resolved.campaignId, id);
    assert.equal(
      resolved.summarySha256,
      createHash('sha256').update(original).digest('hex'),
    );
    assert.equal(resolved.rawSha256, report.rawVerified.sha256);
    report.admissions = resolved.admissions;
  } else assert.equal(report.status, 'passed');
  assert.ok(report.admissions.length > 0);
  for (const item of report.admissions) {
    assert.match(item.attemptId, uuid);
    assert.match(item.executionId, uuid);
    assert.match(item.readHash, /^[a-f0-9]{64}$/);
  }
  return report;
}

async function loadHistory(id) {
  const seen = new Set(),
    chain = [];
  while (id) {
    assert.ok(!seen.has(id), 'CYCLIC_CAMPAIGN_HISTORY');
    seen.add(id);
    const report = await cohortReport(id);
    chain.unshift(report);
    id = report.baseline?.campaignId;
  }
  const admissions = [],
    attempts = new Set(),
    executions = new Set();
  for (const report of chain) {
    assert.equal(
      report.baseline?.count ?? 0,
      admissions.length,
      'HISTORICAL_BASELINE_COUNT',
    );
    for (const row of report.admissions) {
      assert.ok(
        !attempts.has(row.attemptId) && !executions.has(row.executionId),
        'DUPLICATE_CAMPAIGN_ADMISSION',
      );
      attempts.add(row.attemptId);
      executions.add(row.executionId);
      admissions.push(row);
    }
  }
  return admissions;
}

async function vmLedger(pool) {
  // Slot 1 existed implicitly before the capacity migration. Its explicit
  // default must verify against historical receipts without changing their hashes.
  const rows = (
    await pool.query(`SELECT r.execution_id AS "executionId", r.provider_resource_id AS "bootId",
    r.cleanup_state AS "cleanupState", a.id AS "attemptId", a.student_id AS "actorId",
    encode(sha256(convert_to((CASE WHEN to_jsonb(r)->>'host_slot'='1' THEN to_jsonb(r)-'host_slot'
      ELSE to_jsonb(r) END)::text,'UTF8')),'hex') AS "resourceHash",
    encode(sha256(convert_to(to_jsonb(a)::text,'UTF8')),'hex') AS "attemptHash",
    (SELECT count(*)::int FROM app_private.attempt_results ar WHERE ar.attempt_id=a.id) AS results,
    (SELECT array_agg(event_type ORDER BY event_type) FROM app_private.attempt_events e WHERE e.attempt_id=a.id) AS events,
    CASE WHEN r.provider_resource_id IS NULL THEN r.cleanup_proof @> jsonb_build_object(
      'kind','NOT_STARTED','executionId',r.execution_id,'creationId',r.creation_id,'resourceId',null,
      'hostId',r.context->>'hostId','brokerGeneration',r.context->>'brokerGeneration',
      'qemuAbsent',true,'overlaysAbsent',true) END AS "notStartedProof"
    FROM app_private.local_vm_resources r LEFT JOIN app.attempts a ON a.execution_id=r.execution_id
    ORDER BY r.execution_id`)
  ).rows;
  return rows.map(({ notStartedProof, ...row }) =>
    row.bootId === null ? { ...row, notStartedProof } : row,
  );
}

function verifyLedger(rows, admissions) {
  assert.equal(rows.length, admissions.length, 'UNEXPECTED_VM_LEDGER_SIZE');
  const boots = rows.filter((r) => r.bootId !== null).map((r) => r.bootId);
  assert.equal(new Set(boots).size, boots.length, 'SHARED_BOOT');
  for (const row of rows) {
    const expected = admissions.find((r) => r.executionId === row.executionId);
    assert.equal(row.attemptId, expected?.attemptId, 'UNEXPECTED_ATTEMPT');
    if (expected.startOutcome === 'NOT_STARTED') {
      assert.equal(row.bootId, null);
      assert.equal(row.notStartedProof, true);
    } else assert.match(row.bootId, uuid);
    assert.equal(row.cleanupState, 'VERIFIED');
    assert.equal(row.results, 1);
    assert.deepEqual(row.events, ['ATTEMPT_SUBMITTED', 'EXECUTION_COMPLETED']);
  }
}

async function reread() {
  assert.ok(previousId, 'A_COMPLETED_CAMPAIGN_ID_IS_REQUIRED');
  const cumulative = command === 'reread-history';
  const admissions = cumulative
    ? await loadHistory(previousId)
    : (await cohortReport(previousId)).admissions;
  const server = JSON.parse(
    await readFile(join(profileDirectory, 'nest-process.json'), 'utf8'),
  );
  assert.ok(Number.isSafeInteger(server.pid) && server.pid > 0);
  assert.ok(
    (await readFile('/proc/' + server.pid + '/cmdline', 'utf8'))
      .split('\0')
      .includes(join(root, 'apps/api/dist/main.js')),
  );
  const token = await bundle();
  assert.equal(server.bundleSha256, token.sha256);
  assert.equal(server.releaseId, releaseId);
  const pool = new pg.Pool({ connectionString: state.migrationUrl, max: 1 });
  try {
    const actors = await loginCanonicalActors(state);
    const ledger = await vmLedger(pool);
    const selected = cumulative
      ? ledger
      : ledger.filter((r) =>
          admissions.some((a) => a.executionId === r.executionId),
        );
    verifyLedger(selected, admissions);
    const rows = [];
    for (const row of selected) {
      const actor = actors.find((a) => a.id === row.actorId);
      assert.ok(actor);
      const get = await fetch(
        ctx.apiUrl + '/api/v1/attempts/' + row.attemptId,
        {
          headers: { Authorization: 'Bearer ' + actor.token },
          signal: AbortSignal.timeout(12000),
        },
      );
      assert.equal(get.status, 200, 'PERSISTED_ATTEMPT_READ_FAILED');
      const payload = attemptResponseSchema.parse(await get.json());
      const readHash = canonicalHash(payload.data);
      assert.equal(
        readHash,
        admissions.find((a) => a.attemptId === row.attemptId).readHash,
      );
      const session = JSON.parse(
        Buffer.from(actor.token.split('.')[1], 'base64url').toString(),
      ).session_id;
      assert.match(session, uuid);
      rows.push({
        ...row,
        status: get.status,
        requestId: payload.requestId,
        readHash,
        sessionIdSha256: canonicalHash(session),
      });
    }
    const observedAt = new Date().toISOString();
    const receipt = join(
      profileDirectory,
      'runs',
      previousId,
      (cumulative ? 'post-restart-history-' : 'post-restart-readback-') +
        randomUUID() +
        '.json',
    );
    await writeFile(
      receipt,
      JSON.stringify(
        {
          campaignId: previousId,
          scope: cumulative ? 'cumulative' : 'single-cohort',
          observedAt,
          releaseId,
          apiBundle: token,
          server,
          verified: rows.length,
          rows,
        },
        null,
        2,
      ) + '\n',
      { flag: 'wx', mode: 0o600 },
    );
    console.log(
      'Relectura HTTP y PostgreSQL ' +
        rows.length +
        '/' +
        admissions.length +
        ': ' +
        receipt,
    );
  } finally {
    await pool.end();
  }
}

async function verifyHistory() {
  assert.ok(previousId, 'A_COMPLETED_CAMPAIGN_ID_IS_REQUIRED');
  const history = await loadHistory(previousId);
  const pool = new pg.Pool({ connectionString: state.migrationUrl, max: 1 });
  try {
    const ledger = await vmLedger(pool);
    verifyLedger(ledger, history);
    console.log(
      JSON.stringify({
        campaignId: previousId,
        total: history.length,
        ledgerSha256: canonicalHash(ledger),
      }),
    );
  } finally {
    await pool.end();
  }
}

// Keep the failed measurement immutable. Only an authenticated read and a complete
// ledger reconciliation may link its confirmed receipts into a subsequent baseline.
async function reconcile() {
  assert.ok(previousId, 'FAILED_CAMPAIGN_REQUIRED');
  const directory = join(profileDirectory, 'runs', previousId);
  const original = await readFile(join(directory, 'summary.json'));
  const report = JSON.parse(original);
  assert.equal(report.campaignId, previousId);
  assert.equal(report.status, 'failed');
  const raw = await readFile(join(directory, 'http.jsonl'));
  const rawSha256 = createHash('sha256').update(raw).digest('hex');
  assert.equal(rawSha256, report.rawVerified.sha256);
  const rows = raw
    .toString('utf8')
    .trim()
    .split('\n')
    .map((line) => JSON.parse(line));
  assert.equal(rows.length, report.rawVerified.records);
  const pool = new pg.Pool({ connectionString: state.migrationUrl, max: 1 });
  try {
    const prior = report.baseline.campaignId
      ? await loadHistory(report.baseline.campaignId)
      : [];
    const ledger = await vmLedger(pool);
    const before = ledger.filter((r) =>
      prior.some((a) => a.executionId === r.executionId),
    );
    assert.equal(canonicalHash(before), report.baseline.sha256);
    const actors = await loginCanonicalActors(state);
    const admissions = new Map(),
      receipts = [];
    for (const row of rows) {
      assert.deepEqual(
        row,
        JSON.parse(
          await readFile(
            join(directory, 'raw-' + row.phase + '-' + row.index + '.json'),
            'utf8',
          ),
        ),
      );
      const keys = (
        await pool.query(
          'SELECT resource_id FROM app.operation_keys WHERE actor_id=$1 AND key=$2',
          [row.actorId, row.key],
        )
      ).rows;
      if (
        row.status === 503 &&
        !keys.length &&
        [
          'PERSISTENCE_UNAVAILABLE',
          'RUNNER_BUSY',
          'DEPENDENCY_UNAVAILABLE',
        ].includes(row.errorCode)
      ) {
        receipts.push({
          key: row.key,
          actorId: row.actorId,
          status: row.status,
          errorCode: row.errorCode,
          operations: 0,
        });
        continue;
      }
      const recovered =
        row.status === 503 && row.errorCode === 'DEPENDENCY_UNAVAILABLE';
      assert.ok(
        row.status === 201 || recovered,
        'UNEXPECTED_RECONCILIATION_STATUS',
      );
      assert.equal(keys.length, 1);
      const attemptId = keys[0].resource_id;
      if (!recovered) assert.equal(attemptId, row.attemptId);
      const actor = actors.find((a) => a.id === row.actorId);
      const get = await fetch(ctx.apiUrl + '/api/v1/attempts/' + attemptId, {
        headers: { Authorization: 'Bearer ' + actor.token },
        signal: AbortSignal.timeout(12000),
      });
      assert.equal(get.status, 200);
      const data = attemptResponseSchema.parse(await get.json()).data;
      const readHash = canonicalHash(data);
      assert.equal(data.attemptId, attemptId);
      if (row.submittedCodeSha256)
        assert.equal(
          createHash('sha256').update(data.code).digest('hex'),
          row.submittedCodeSha256,
        );
      assert.equal(data.activityId, row.activityId);
      assert.equal(data.assignmentId, row.assignmentId);
      if (!recovered) {
        assert.equal(readHash, row.publicResultSha256);
        assert.equal(data.executionId, row.executionId);
        assert.equal(data.technicalResult.diagnosisCode, row.diagnosis);
      }
      const resource = ledger.find((entry) => entry.attemptId === attemptId);
      assert.ok(
        resource &&
          resource.executionId === data.executionId &&
          resource.actorId === row.actorId,
      );
      const markers = data.technicalResult.visibleTestResults.map((v) =>
        v.stdout.trimEnd(),
      );
      if (data.technicalResult.diagnosisCode === 'SUCCESS') {
        assert.ok(!recovered);
        assert.equal(markers.length, 2);
        assert.equal(new Set(markers).size, 1);
        assert.match(markers[0], /^ALZ-[a-f0-9-]{36}$/);
        assert.ok(data.code.includes(markers[0]));
      } else {
        assert.equal(data.technicalResult.diagnosisCode, 'UNKNOWN');
        assert.equal(data.technicalResult.infrastructureStatus, 'FAILED');
        assert.equal(markers.length, 0);
      }
      admissions.set(row.key, {
        attemptId,
        executionId: data.executionId,
        startOutcome: resource.bootId === null ? 'NOT_STARTED' : 'RETIRED',
        readHash,
      });
      receipts.push({
        key: row.key,
        actorId: row.actorId,
        status: row.status,
        errorCode: row.errorCode,
        completedAfterHttp: recovered,
        diagnosis: data.technicalResult.diagnosisCode,
        infrastructureStatus: data.technicalResult.infrastructureStatus,
        readbackStatus: 200,
        marker: markers[0],
        publicMarkerMatches: markers.length,
        ...admissions.get(row.key),
      });
    }
    verifyLedger(ledger, [...prior, ...admissions.values()]);
    const receipt = {
      campaignId: previousId,
      status: 'fully-accounted',
      observedAt: new Date().toISOString(),
      summarySha256: createHash('sha256').update(original).digest('hex'),
      rawSha256,
      priorPreserved: prior.length,
      total: ledger.length,
      admissions: [...admissions.values()],
      receipts,
    };
    await writeFile(
      join(directory, 'reconciliation.json'),
      JSON.stringify(receipt, null, 2) + '\n',
      { flag: 'wx', mode: 0o600 },
    );
    console.log(
      'Reconciled ' +
        rows.length +
        ' responses, ' +
        admissions.size +
        ' stored, ' +
        prior.length +
        ' preserved.',
    );
  } finally {
    await pool.end();
  }
}

async function activateSlots(pool, slots) {
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    const available = (
      await client.query(
        "SELECT to_regclass('app_private.local_vm_host_capacity') IS NOT NULL AS found",
      )
    ).rows[0].found;
    if (!available) {
      assert.equal(slots, 1, 'INSTALL_HOST_SLOT_MIGRATION');
      await client.query('COMMIT');
      return {
        hostId,
        previous: null,
        active: 1,
        historicalDefault: true,
        restored: true,
      };
    }
    const previous =
      (
        await client.query(
          'SELECT max_slots FROM app_private.local_vm_host_capacity WHERE host_id=$1 FOR UPDATE',
          [hostId],
        )
      ).rows[0]?.max_slots ?? null;
    await client.query(
      `INSERT INTO app_private.local_vm_host_capacity(host_id,max_slots) VALUES($1,$2)
      ON CONFLICT(host_id) DO UPDATE SET max_slots=EXCLUDED.max_slots`,
      [hostId, slots],
    );
    await client.query('COMMIT');
    return { hostId, previous, active: slots, restored: false };
  } catch (error) {
    await client.query('ROLLBACK');
    throw error;
  } finally {
    client.release();
  }
}

async function restoreSlots(pool, capacity) {
  const restored =
    capacity.previous === null
      ? await pool.query(
          'DELETE FROM app_private.local_vm_host_capacity WHERE host_id=$1 AND max_slots=$2',
          [hostId, capacity.active],
        )
      : await pool.query(
          'UPDATE app_private.local_vm_host_capacity SET max_slots=$2 WHERE host_id=$1 AND max_slots=$3',
          [hostId, capacity.previous, capacity.active],
        );
  assert.equal(restored.rowCount, 1, 'HOST_CAPACITY_CHANGED');
  const after =
    (
      await pool.query(
        'SELECT max_slots FROM app_private.local_vm_host_capacity WHERE host_id=$1',
        [hostId],
      )
    ).rows[0]?.max_slots ?? null;
  assert.equal(after, capacity.previous, 'HOST_CAPACITY_NOT_RESTORED');
  capacity.restored = true;
}

async function campaign() {
  const standby = command === 'run-standby';
  const four = command === 'run-four' || standby;
  const signalDirectory = process.env.ALUNZA_VM_STANDBY_SIGNAL_DIR;
  if (dedicatedProfile === 'dedicated-ssh-standby-v1')
    assert.ok(standby, 'USE_STANDBY_WAVE_GATES');
  if (standby) {
    assert.equal(
      dedicatedProfile,
      'dedicated-ssh-standby-v1',
      'STANDBY_KIT_REQUIRED',
    );
    assert.ok(
      signalDirectory && isAbsolute(signalDirectory),
      'ABSOLUTE_STANDBY_SIGNAL_DIRECTORY_REQUIRED',
    );
    await mkdir(signalDirectory, { recursive: true, mode: 0o700 });
  }
  const campaignId = randomUUID(),
    out = join(profileDirectory, 'runs', campaignId);
  await mkdir(out, { recursive: true, mode: 0o700 });
  const raw = join(out, 'http.jsonl'),
    evidence = join(out, 'durable.jsonl'),
    markers = join(out, 'waves.jsonl');
  const append = (file, row) =>
    appendFile(file, JSON.stringify(row) + '\n', { mode: 0o600 });
  const adminPool = new pg.Pool({
    connectionString: state.migrationUrl,
    max: 4,
  });
  const applicationPool = new pg.Pool({ connectionString: appUrl, max: 3 });
  const report = {
    campaignId,
    profile: four ? 'four-simultaneous' : 'single-slot-admission',
    ...(standby && { preparation: 'four-clean-guests-before-each-wave' }),
    status: 'running',
    releaseId,
    dedicatedProfile,
    kitDescriptorSha256,
    pins: {
      hostId,
      kitManifestSha256: candidate.kitManifestSha256,
      guestSha256: candidate.guestSha256,
      image: candidate.capsuleImageId,
    },
    apiBundle: await bundle(),
    origin:
      'Lenovo WSL Ubuntu → NestJS preproduction loopback → SSH → Ryzen KVM',
    startedAt: new Date().toISOString(),
    waves: [],
  };
  const results = [],
    committed = new Map();
  let fixtures, guard;
  console.log('Campaña ' + campaignId);
  async function save() {
    await writeFile(
      join(out, 'summary.json'),
      JSON.stringify(report, null, 2) + '\n',
      { mode: 0o600 },
    );
  }
  try {
    guard = await adminPool.connect();
    const lock = await guard.query(
      "SELECT pg_try_advisory_lock(hashtextextended('alunza-private-campaign:' || $1::text,0)) AS acquired",
      [hostId],
    );
    assert.equal(lock.rows[0].acquired, true, 'ANOTHER_CAMPAIGN_IS_ACTIVE');
    if (standby) {
      const server = JSON.parse(
        await readFile(join(profileDirectory, 'nest-process.json'), 'utf8'),
      );
      assert.match(server.instanceId, uuid);
      assert.ok(Number.isSafeInteger(server.pid) && server.pid > 0);
      assert.ok(
        (await readFile('/proc/' + server.pid + '/cmdline', 'utf8'))
          .split('\0')
          .includes(join(root, 'apps/api/dist/main.js')),
      );
      assert.equal(server.releaseId, releaseId);
      assert.equal(server.bundleSha256, report.apiBundle.sha256);
      assert.equal(server.kitDescriptorSha256, kitDescriptorSha256);
      assert.equal(server.dedicatedProfile, dedicatedProfile);
      assert.equal(server.runnerEnabled, true);
      const instances = join(
        profileDirectory,
        'measured-standby-api-instances',
      );
      await mkdir(instances, { recursive: true, mode: 0o700 });
      // The first simultaneous release needs a new API process, even if a
      // preceding campaign using that process stopped before a complete wave.
      await writeFile(
        join(instances, server.instanceId + '.json'),
        JSON.stringify({ instanceId: server.instanceId, campaignId }) + '\n',
        { flag: 'wx', mode: 0o600 },
      );
      report.server = server;
    }
    assert.equal(
      (
        await fetch(ctx.apiUrl + '/health/ready', {
          signal: AbortSignal.timeout(5000),
        })
      ).status,
      200,
      'API_NOT_READY',
    );
    if (!standby) report.broker = await inspectBroker();
    const prior = previousId ? await loadHistory(previousId) : [];
    const baseline = await vmLedger(adminPool);
    verifyLedger(baseline, prior);
    report.baseline = {
      campaignId: previousId ?? null,
      count: baseline.length,
      sha256: canonicalHash(baseline),
    };
    report.capacity = await activateSlots(adminPool, four ? 4 : 1);
    await save();
    fixtures = await setupLinuxVmFixture({ state, adminPool, campaignId });
    const actors = await loginLinuxVmActors(state, fixtures.fixturesByActor);
    if (four) {
      for (const actor of actors) {
        const get = await fetch(ctx.apiUrl + '/api/v1/me', {
          headers: { Authorization: 'Bearer ' + actor.token },
          signal: AbortSignal.timeout(12000),
        });
        assert.equal(get.status, 200, 'ACCOUNT_NOT_READY');
        assert.equal(
          meResponseSchema.parse(await get.json()).data.id,
          actor.id,
        );
      }
      report.authenticatedBeforeSubmit = actors.length;
    }
    const observer = await createLinuxVmObserver({
      state,
      adminPool,
      applicationPool,
      actors,
      candidate,
      socketPath,
    });
    const roundStart = performance.now();
    const stopAt = process.env.ALUNZA_VM_CAMPAIGN_END
      ? Date.parse(process.env.ALUNZA_VM_CAMPAIGN_END)
      : Date.now() + 30 * 60 * 1000;
    assert.ok(
      Number.isFinite(stopAt) && stopAt <= Date.now() + 30 * 60 * 1000,
      'INVALID_CAMPAIGN_END',
    );
    function offer(actor) {
      const marker = four ? 'ALZ-' + randomUUID() : null;
      const code = marker
        ? `module.exports.solve=(a,b)=>{console.log("${marker}");return a+b;};`
        : actor.fixtures.SUBMIT.successCode;
      return { actor, key: randomUUID(), marker, code };
    }
    async function send(input, phase, index, origin = performance.now()) {
      assert.ok(
        performance.now() - roundStart < 28 * 60 * 1000 &&
          Date.now() < stopAt - 60000,
        'CAMPAIGN_TIME_LIMIT',
      );
      const { actor, key } = input,
        fixture = actor.fixtures.SUBMIT,
        start = performance.now();
      const row = {
        phase,
        index,
        key,
        actorId: actor.id,
        activityId: fixture.activityId,
        assignmentId: fixture.assignmentId,
        submittedCodeSha256: createHash('sha256')
          .update(input.code)
          .digest('hex'),
        startedAt: new Date().toISOString(),
        offsetMs: start - origin,
      };
      let response, payload;
      try {
        response = await fetch(
          ctx.apiUrl +
            '/api/v1/activities/' +
            fixture.activityId +
            '/exercises/' +
            fixture.assignmentId +
            '/attempts',
          {
            method: 'POST',
            redirect: 'error',
            headers: {
              Authorization: 'Bearer ' + actor.token,
              'Content-Type': 'application/json',
              'Idempotency-Key': key,
            },
            body: JSON.stringify({
              code: input.code,
              exerciseVersionId: fixture.exerciseVersionId,
            }),
            signal: AbortSignal.timeout(50000),
          },
        );
        const bytes = await response.arrayBuffer();
        const end = performance.now();
        row.finishedAt = new Date().toISOString();
        row.bodyBytes = bytes.byteLength;
        row.status = response.status;
        row.durationMs = end - start;
        row.sinceWaveMs = end - origin;
        row.retryAfter = response.headers.get('retry-after');
        payload = JSON.parse(Buffer.from(bytes).toString('utf8'));
        row.requestId = payload.requestId;
        if (row.status === 201) {
          row.attemptId = payload.data?.attemptId;
          row.executionId = payload.data?.executionId;
          row.publicResultSha256 = canonicalHash(payload.data);
          row.diagnosis = payload.data?.technicalResult?.diagnosisCode;
        } else row.errorCode = payload.error?.code;
      } catch (error) {
        row.durationMs = performance.now() - start;
        row.transportError = error.name;
      }
      results.push(row);
      await writeFile(
        join(out, 'raw-' + phase + '-' + index + '.json'),
        JSON.stringify(row) + '\n',
        { flag: 'wx', mode: 0o600 },
      );
      return { input, row, payload };
    }
    async function confirm({ input, row, payload }) {
      const { actor, key } = input,
        fixture = actor.fixtures.SUBMIT;
      if (row.status === 503) {
        const parsed = errorResponseSchema.parse(payload);
        assert.ok(
          parsed.error.code === 'RUNNER_BUSY' &&
            parsed.error.retryable &&
            row.retryAfter === '1',
          'UNEXPECTED_503',
        );
        const op = (
          await adminPool.query(
            'SELECT count(*)::int AS n FROM app.operation_keys WHERE actor_id=$1 AND key=$2',
            [actor.id, key],
          )
        ).rows[0];
        assert.equal(op.n, 0, 'BUSY_LEFT_OPERATION');
        const facts = await observer.observe({
          actorId: actor.id,
          mode: 'SUBMIT',
          key,
        });
        assert.ok(
          facts.executionId === null &&
            facts.attemptCount === 0 &&
            !facts.vmCreations.length,
          'BUSY_LEFT_STATE',
        );
        await append(evidence, {
          phase: row.phase,
          index: row.index,
          key,
          operationCount: 0,
          facts,
        });
        return;
      }
      assert.equal(row.status, 201, 'UNEXPECTED_SUBMIT_STATUS');
      const { failures, data } = validateHttpPayload(payload, {
        actor,
        fixture,
        mode: 'SUBMIT',
        code: input.code,
        status: row.status,
      });
      assert.deepEqual(failures, [], 'INVALID_SUBMIT_RESPONSE');
      const facts = await observer.observe({
        actorId: actor.id,
        mode: 'SUBMIT',
        key,
      });
      assertDurable(facts, data, actor, 'SUBMIT', input.code, candidate);
      let studentEvidence;
      if (four) {
        const visible = data.technicalResult.visibleTestResults;
        assert.equal(visible.length, 2);
        assert.ok(
          visible.every(
            (result) =>
              result.passed &&
              result.stdout.trimEnd() === input.marker &&
              result.stderr === '',
          ),
          'STUDENT_OUTPUT_MARKER_MISMATCH',
        );
        const vm = (
          await adminPool.query(
            `SELECT r.host_slot AS slot, r.input_sha256 AS "inputSha256", r.prepared_at AS "preparedAt",
          r.dispatched_at AS "dispatchedAt", r.confirmed_at AS "confirmedAt", r.cleanup_verified_at AS "cleanupVerifiedAt",
          a.xmin::text AS "attemptTransactionId", a.submitted_at AS "attemptSubmittedAt",
          CASE WHEN current_setting('track_commit_timestamp')='on' THEN pg_xact_commit_timestamp(a.xmin) END AS "attemptCommittedAt"
          FROM app_private.local_vm_resources r JOIN app.attempts a ON a.execution_id=r.execution_id WHERE r.execution_id=$1`,
            [data.executionId],
          )
        ).rows[0];
        assert.ok(vm && vm.slot >= 1 && vm.slot <= 4);
        assert.match(vm.inputSha256, /^[a-f0-9]{64}$/);
        studentEvidence = {
          marker: input.marker,
          codeSha256: facts.codeSha256,
          publicMarkerMatches: visible.length,
          runtimeMs: data.technicalResult.runtimeMs,
          ...vm,
        };
      }
      const get = await fetch(
        ctx.apiUrl + '/api/v1/attempts/' + data.attemptId,
        {
          headers: { Authorization: 'Bearer ' + actor.token },
          signal: AbortSignal.timeout(12000),
        },
      );
      assert.equal(get.status, 200, 'ATTEMPT_READ_FAILED');
      const publicRead = attemptResponseSchema.parse(await get.json()).data;
      assert.equal(
        canonicalHash(publicRead),
        canonicalHash(data),
        'ATTEMPT_READ_DIFFERS',
      );
      const events = (
        await adminPool.query(
          'SELECT event_type FROM app_private.attempt_events WHERE attempt_id=$1 ORDER BY event_type',
          [data.attemptId],
        )
      ).rows.map((r) => r.event_type);
      assert.deepEqual(events, ['ATTEMPT_SUBMITTED', 'EXECUTION_COMPLETED']);
      const previous = committed.get(key);
      if (previous)
        assert.equal(
          previous.attemptId,
          data.attemptId,
          'REPLAY_CREATED_ATTEMPT',
        );
      committed.set(key, {
        attemptId: data.attemptId,
        executionId: data.executionId,
        readHash: canonicalHash(publicRead),
      });
      await append(evidence, {
        phase: row.phase,
        index: row.index,
        key,
        facts,
        events,
        studentEvidence,
        readHash: canonicalHash(publicRead),
      });
    }
    if (!four) {
      const initial = offer(actors[0]);
      for (const phase of ['initial', 'replay']) {
        const result = await send(initial, phase, 0);
        assert.equal(result.row.status, 201, 'FIRST_SUBMIT_FAILED');
        await confirm(result);
      }
    }
    if (four)
      report.wal = {
        start: (
          await adminPool.query(
            'SELECT pg_current_wal_insert_lsn()::text AS lsn',
          )
        ).rows[0].lsn,
      };
    if (standby)
      await append(join(out, 'postgres-clock.jsonl'), {
        phase: 'before',
        ...(await observeDatabaseClock(applicationPool)),
      });
    const previousBoots = new Set();
    let previousWaveEnd;
    for (let wave = 1; wave <= 5; wave++) {
      let gate;
      if (standby) {
        gate = await waitForStandbyWave({
          directory: signalDirectory,
          campaignId,
          wave,
          authenticated: actors.length,
          previousBoots,
          generation: report.broker?.generation,
          deadline: stopAt - 60000,
        });
      }
      const currentBroker = await inspectBroker();
      report.broker ??= currentBroker;
      const expected = report.broker;
      assert.deepEqual(currentBroker, expected, 'BROKER_CHANGED_BETWEEN_WAVES');
      if (gate)
        assert.equal(
          gate.evidence.generation,
          expected.generation,
          'STANDBY_SIGNAL_BROKER_MISMATCH',
        );
      const inputs = Array.from({ length: 4 }, (_, i) =>
        offer(actors[(i + (wave % 2) * 4) % 8]),
      );
      assert.equal(
        new Set(inputs.map((x) => x.actor.id)).size,
        4,
        'DISTINCT_STUDENTS_REQUIRED',
      );
      const origin = performance.now();
      const t0 = new Date().toISOString();
      const offers = await Promise.all(
        inputs.map((input, i) => send(input, 'wave-' + wave, i, origin)),
      );
      if (gate) {
        const last = Math.max(
          ...offers.map(
            ({ row }) => row.sinceWaveMs ?? row.offsetMs + row.durationMs,
          ),
        );
        const timing = {
          ...gate.evidence,
          t0,
          awaitingToFirstPostMs: origin - gate.awaitingStart,
          awaitingToLastResponseMs: origin + last - gate.awaitingStart,
          previousLastResponseToFirstPostMs:
            previousWaveEnd === undefined ? null : origin - previousWaveEnd,
          previousLastResponseToLastResponseMs:
            previousWaveEnd === undefined
              ? null
              : origin + last - previousWaveEnd,
          lastResponseFromT0Ms: last,
          responses: offers.map(({ row }) => ({
            index: row.index,
            status: row.status ?? null,
            error: row.errorCode ?? row.transportError ?? null,
          })),
        };
        await append(join(out, 'standby-waves.jsonl'), timing);
        previousWaveEnd = origin + last;
      }
      for (const result of offers) await confirm(result);
      const completed = offers.filter((x) => x.row.status === 201);
      if (gate && completed.length) {
        const ids = completed.map(({ row }) => row.executionId);
        const assigned = (
          await adminPool.query(
            'SELECT execution_id AS "executionId", provider_resource_id AS "bootId" FROM app_private.local_vm_resources WHERE execution_id=ANY($1::uuid[])',
            [ids],
          )
        ).rows;
        assert.equal(assigned.length, ids.length);
        assert.equal(new Set(assigned.map((x) => x.bootId)).size, ids.length);
        assert.ok(
          assigned.every((x) => gate.evidence.bootIds.includes(x.bootId)),
          'SUBMIT_DID_NOT_USE_DECLARED_READY_BOOT',
        );
        await append(join(out, 'standby-assignments.jsonl'), {
          wave,
          assigned,
        });
      }
      if (!standby) assert.ok(completed.length > 0, 'NO_WAVE_ADMISSION');
      const metrics = {
        wave,
        initialAccepted: completed.length,
        initialBusy: offers.length - completed.length,
        allFirstResponsesMs: Math.max(...offers.map((x) => x.row.sinceWaveMs)),
      };
      if (four) {
        // Includes each student's start skew and the last response body from this shared release.
        metrics.allFourSavedMs =
          completed.length === inputs.length
            ? metrics.allFirstResponsesMs
            : null;
        metrics.allFourSavedBelow5000Ms =
          metrics.allFourSavedMs !== null && metrics.allFourSavedMs < 5000;
        const firstStarts = offers.map(({ row }) => row.offsetMs);
        metrics.requestStartSpreadMs =
          Math.max(...firstStarts) - Math.min(...firstStarts);
        metrics.allFourHttpInFlightMs = Math.max(
          0,
          Math.min(...offers.map(({ row }) => row.sinceWaveMs)) -
            Math.max(...firstStarts),
        );
        metrics.admittedBelow5000Ms = completed.filter(
          ({ row }) => row.durationMs < 5000,
        ).length;
        metrics.submissions = offers.map(({ row }) => ({
          index: row.index,
          actorId: row.actorId,
          key: row.key,
          status: row.status,
          attemptId: row.attemptId,
          executionId: row.executionId,
          durationMs: row.durationMs,
          sinceWaveMs: row.sinceWaveMs,
        }));
        if (standby ? completed.length > 0 && !report.replay : wave === 1) {
          const original = completed[0];
          const before = await vmLedger(adminPool);
          const replay = await send(
            original.input,
            'replay',
            original.row.index,
          );
          await confirm(replay);
          assert.equal(replay.row.status, 201);
          assert.equal(replay.row.attemptId, original.row.attemptId);
          assert.equal(replay.row.executionId, original.row.executionId);
          assert.deepEqual(
            await vmLedger(adminPool),
            before,
            'REPLAY_CHANGED_LEDGER',
          );
          report.replay = {
            attemptId: replay.row.attemptId,
            executionId: replay.row.executionId,
            durationMs: replay.row.durationMs,
            unchangedLedgerSha256: canonicalHash(before),
          };
        }
      } else if (wave === 5) {
        const completions = completed.map((x) => ({
          key: x.input.key,
          attemptId: x.row.attemptId,
          sinceWaveMs: x.row.sinceWaveMs,
        }));
        for (const result of offers.filter((x) => x.row.status === 503)) {
          await delay(Number(result.row.retryAfter) * 1000);
          assert.deepEqual(
            await inspectBroker(),
            expected,
            'BROKER_NOT_READY_FOR_RETRY',
          );
          const retry = await send(
            result.input,
            'wave-5-retry',
            result.row.index,
            origin,
          );
          await confirm(retry);
          assert.equal(retry.row.status, 201, 'FINAL_RETRY_NOT_ADMITTED');
          completions.push({
            key: retry.input.key,
            attemptId: retry.row.attemptId,
            sinceWaveMs: retry.row.sinceWaveMs,
          });
        }
        metrics.completions = completions;
        metrics.allFourConfirmedMs = Math.max(
          ...completions.map((x) => x.sinceWaveMs),
        );
      }
      report.waves.push(metrics);
      await append(markers, metrics);
      await save();
      console.log(
        'Ola ' +
          wave +
          ' completada: ' +
          metrics.initialAccepted +
          ' aceptados y ' +
          metrics.initialBusy +
          ' ocupados.',
      );
    }
    const admissions = [...committed.values()];
    if (standby) assert.ok(admissions.length > 0, 'NO_STANDBY_ADMISSIONS');
    const all = await vmLedger(adminPool);
    verifyLedger(all, [...prior, ...admissions]);
    const older = all.filter((row) =>
      prior.some((a) => a.executionId === row.executionId),
    );
    assert.deepEqual(older, baseline, 'BASELINE_CHANGED');
    report.preexistingPreserved = {
      count: older.length,
      sha256: canonicalHash(older),
    };
    report.totalIncludingPrevious = all.length;
    const counts = {
      resources: admissions.length,
      retired: admissions.length,
      boots: admissions.length,
    };
    assert.equal(
      new Set(admissions.map((x) => x.attemptId)).size,
      admissions.length,
    );
    if (standby) {
      const finalBroker = await inspectBroker(true);
      assert.equal(finalBroker.generation, report.broker.generation);
      report.finalBroker = finalBroker;
      await append(join(out, 'postgres-clock.jsonl'), {
        phase: 'after',
        ...(await observeDatabaseClock(applicationPool)),
      });
    } else assert.deepEqual(await inspectBroker(), report.broker);
    assert.equal(
      results.filter((r) => /^wave-\d$/.test(r.phase)).length,
      20,
      'MISSING_CONCURRENT_RESPONSES',
    );
    report.counts = counts;
    report.admissions = admissions;
    report.status = 'passed';
  } catch (error) {
    report.status = 'failed';
    report.failure = String(error.message).split('\n')[0].slice(0, 180);
    throw error;
  } finally {
    report.finishedAt = new Date().toISOString();
    const first = results.filter((r) => /^wave-\d$/.test(r.phase));
    report.http = {
      all: stats(first),
      admitted: stats(first.filter((r) => r.status === 201)),
      busy: stats(first.filter((r) => r.errorCode === 'RUNNER_BUSY')),
      otherErrors: stats(
        first.filter((r) => r.status !== 201 && r.errorCode !== 'RUNNER_BUSY'),
      ),
    };
    if (four) {
      const successful = first.filter(
        (r) => r.status === 201 && r.diagnosis === 'SUCCESS',
      );
      const below = successful.filter((r) => r.durationMs < 5000).length;
      const confirmed = first.filter((r) => r.status === 201).length;
      report.target = {
        thresholdMsExclusive: 5000,
        submitted: first.length,
        admitted: confirmed,
        successful: successful.length,
        admittedBelowThreshold: below,
        fractionOfRequests: first.length ? below / first.length : null,
        fractionOfAdmitted: confirmed ? below / confirmed : null,
        allWavesAdmittedFour:
          report.waves.length === 5 &&
          report.waves.every((r) => r.initialAccepted === 4),
        allTwentyBelowThreshold: below === 20,
        groupsMeasured: report.waves.length,
        groupsBelowThreshold: report.waves.filter(
          (wave) => wave.allFourSavedBelow5000Ms,
        ).length,
        allFiveGroupsBelowThreshold:
          report.waves.length === 5 &&
          report.waves.every((wave) => wave.allFourSavedBelow5000Ms),
        groupLatency: stats(
          report.waves
            .filter((wave) => wave.allFourSavedMs != null)
            .map((wave) => ({ durationMs: wave.allFourSavedMs })),
        ),
      };
    }
    try {
      if (fixtures) await fixtures.close();
    } finally {
      if (report.capacity && !report.capacity.restored) {
        try {
          await restoreSlots(adminPool, report.capacity);
        } catch {
          report.status = 'failed';
          report.failure = 'HOST_CAPACITY_RESTORATION_FAILED';
          process.exitCode = 1;
        }
      }
      if (report.wal) {
        try {
          report.wal.end = (
            await adminPool.query(
              'SELECT pg_current_wal_insert_lsn()::text AS lsn',
            )
          ).rows[0].lsn;
        } catch {
          report.wal.captureError = 'WAL_END_UNAVAILABLE';
        }
      }
      guard?.release(true); // Close the lock-owning session, including after a failed campaign.
      await Promise.all([adminPool.end(), applicationPool.end()]);
      const lines = results.map((r) => JSON.stringify(r) + '\n').join('');
      await writeFile(raw, lines, { flag: 'wx', mode: 0o600 });
      const persisted = await readFile(raw, 'utf8');
      assert.equal(persisted, lines);
      const names = (await readdir(out)).filter(
        (n) => n.startsWith('raw-') && n.endsWith('.json'),
      );
      assert.equal(
        names.length,
        results.length,
        'INCOMPLETE_INDIVIDUAL_RECEIPTS',
      );
      for (const row of results) {
        assert.deepEqual(
          JSON.parse(
            await readFile(
              join(out, 'raw-' + row.phase + '-' + row.index + '.json'),
              'utf8',
            ),
          ),
          JSON.parse(JSON.stringify(row)),
          'RECEIPT_DIFFERS',
        );
      }
      report.rawVerified = {
        records: results.length,
        concurrent: first.length,
        sha256: createHash('sha256').update(persisted).digest('hex'),
      };
      await save();
      console.log(out);
    }
  }
}

try {
  if (command === 'serve' || command === 'serve-read') await serve();
  else if (['run', 'run-four', 'run-standby'].includes(command))
    await campaign();
  else if (command === 'inspect')
    console.log(JSON.stringify(await inspectBroker()));
  else if (command === 'reread' || command === 'reread-history') await reread();
  else if (command === 'verify-history') await verifyHistory();
  else if (command === 'reconcile') await reconcile();
  else
    throw new Error(
      'Use serve, serve-read, inspect, run, run-four, run-standby, reread, reread-history, reconcile or verify-history.',
    );
} catch (error) {
  console.error(String(error.message).split('\n')[0].slice(0, 180));
  process.exitCode = 1;
}
