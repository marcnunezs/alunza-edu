import assert from 'node:assert/strict';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { performance } from 'node:perf_hooks';
import pg from 'pg';
import { command, OWNER_LABEL } from '../infra/runner/capsule.mjs';
import { localDockerEngine } from '../infra/runner/docker-engine.mjs';
import { context, readState, root } from './local.mjs';
import { inspectDemoBindings } from './local-demo-check.mjs';
import {
  assertRuntimeTarget,
  localDemoTarget,
  localDemoWorkspaceDirectory,
  submitVerificationTarget,
} from './local-target.mjs';

const uuid = /^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/i;
const diagnosis = [
  'SUCCESS',
  'FAILED_TEST',
  'SYNTAX_ERROR',
  'RUNTIME_ERROR',
  'TIMEOUT',
  'UNKNOWN',
];
const recent = "now() - interval '24 hours'";
const id = (v) => (typeof v === 'string' && uuid.test(v) ? v : null);
export function parseOperationsArgs(args) {
  if (args.length === 0) return {};
  if (args.length === 2 && args[0] === '--attempt' && id(args[1]))
    return { attemptId: args[1] };
  throw new Error('LOCAL_OPERATIONS_INVALID_ARGUMENT');
}

async function probe(url, api = false, fetcher = fetch) {
  const started = performance.now();
  let httpStatus = null,
    requestId = null,
    release = null;
  try {
    const response = await fetcher(url, {
      redirect: 'error',
      signal: AbortSignal.timeout(3000),
    });
    httpStatus = response.status;
    if (api) {
      requestId = id(response.headers.get('x-request-id'));
      const label = response.headers.get('x-release-id');
      if (label === 'foundation-local' || /^[a-f0-9]{40}$/.test(label ?? ''))
        release = label;
    }
    await response.body?.cancel();
  } catch {
    /* No HTTP response, or the dependency did not finish in time. */
  }
  return {
    status:
      httpStatus === 200 && (!api || requestId) ? 'available' : 'unavailable',
    httpStatus,
    requestId,
    release,
    durationMs: Math.round(performance.now() - started),
  };
}

async function databaseOwner(target) {
  const engine = await localDockerEngine(command, AbortSignal.timeout(4000));
  const dockerOptions = {
    dockerHost: engine.endpoint,
    apiVersion: engine.apiVersion,
    timeoutMs: 3000,
    maxBytes: 8192,
  };
  const inspect = await command(
    [
      'inspect',
      '--format',
      '{"running":{{.State.Running}},"project":{{json (index .Config.Labels "com.supabase.cli.project")}},"ports":{{json .NetworkSettings.Ports}}}',
      'supabase_db_' + target.projectId,
    ],
    dockerOptions,
  );
  assert.ok(inspect.code === 0 && !inspect.stopped);
  const observed = JSON.parse(inspect.stdout);
  assert.equal(observed.project, target.projectId);
  inspectDemoBindings(observed, target);
  return dockerOptions;
}

async function queueMetrics(db) {
  const rows = (
    await db.query(`WITH jobs AS (
    SELECT 'materials' AS queue, lifecycle_status IN ('UPLOADING','QUEUED') AS waiting,
      lifecycle_status='RUNNING' AS running, lifecycle_status='FAILED' AND completed_at>=${recent} AS failed,
      lease_until, created_at, greatest(attempt_count-1,0) AS retries FROM app.material_jobs
    UNION ALL SELECT 'help',lifecycle_status='QUEUED',lifecycle_status='RUNNING',
      lifecycle_status='CANCELLED' AND completed_at>=${recent},lease_until,requested_at,NULL::int FROM app.feedback_requests
    UNION ALL SELECT 'invitations',state IN ('QUEUED','UNCERTAIN'),state='RUNNING',
      state='FAILED' AND updated_at>=${recent},lease_until,created_at,greatest(attempt_count-1,0) FROM app.invitation_deliveries
  ) SELECT queue, count(*) FILTER (WHERE waiting)::int AS waiting, count(*) FILTER (WHERE running)::int AS running,
    count(*) FILTER (WHERE failed)::int AS "failedOrCancelledLast24h",
    sum(retries) FILTER (WHERE created_at>=${recent})::int AS "retriesForJobsCreatedLast24h",
    count(*) FILTER (WHERE (waiting OR running) AND lease_until < now())::int AS "expiredLeases",
    floor(extract(epoch FROM (now()-min(created_at) FILTER (WHERE waiting))))::float8 AS "oldestWaitingSeconds"
    FROM jobs GROUP BY queue`)
  ).rows;
  const queues = {};
  for (const queue of ['materials', 'help', 'invitations']) {
    const entry = rows.find((r) => r.queue === queue);
    queues[queue] = {
      waiting: entry?.waiting ?? 0,
      running: entry?.running ?? 0,
      failedOrCancelledLast24h: entry?.failedOrCancelledLast24h ?? 0,
      retriesForJobsCreatedLast24h:
        queue === 'help' ? null : (entry?.retriesForJobsCreatedLast24h ?? 0),
      expiredLeases: entry?.expiredLeases ?? 0,
      oldestWaitingSeconds: entry?.oldestWaitingSeconds ?? null,
    };
  }
  // Signal lanes are recurrent schedules. An idle lane is not necessarily a queued job.
  queues.signals = (
    await db.query(`SELECT count(*) FILTER (WHERE lease_until>=now())::int AS "activeLeases",
    count(*) FILTER (WHERE lease_until<now())::int AS "expiredLeases",
    count(*) FILTER (WHERE failed_at IS NOT NULL)::int AS "failedLanes" FROM app_private.signal_jobs`)
  ).rows[0];
  return queues;
}

async function runnerMetrics(db) {
  return (
    await db.query(`WITH reservations AS (
     SELECT 'RUN' AS mode,lifecycle_status,lease_until,cleanup_verified,admitted_at FROM app.executions
     UNION ALL SELECT 'SUBMIT',lifecycle_status,lease_until,cleanup_verified,admitted_at FROM app_private.submission_reservations
   ) SELECT count(*) FILTER (WHERE lifecycle_status<>'COMPLETED')::int AS "inFlight",
     count(*) FILTER (WHERE lifecycle_status<>'COMPLETED' AND lease_until < now() AND NOT cleanup_verified)::int AS "expiredWithoutCleanup",
     count(*) FILTER (WHERE admitted_at>=${recent} AND mode='RUN')::int AS "runsAdmittedLast24h",
     count(*) FILTER (WHERE admitted_at>=${recent} AND mode='SUBMIT')::int AS "submitsAdmittedLast24h",
     (SELECT count(*)::int FROM app.attempts WHERE submitted_at>=${recent}) AS "attemptsCommittedLast24h"
     FROM reservations`)
  ).rows[0];
}

async function usageMetrics(db) {
  const rows = (
    await db.query(`SELECT provider,phase,count(*)::int AS receipts,
    count(*) FILTER (WHERE state='UNKNOWN')::int AS "unknownReceipts",
    count(*) FILTER (WHERE state='DISPATCHED')::int AS "unsettledReceipts",
    count(*) FILTER (WHERE outcome='ERROR')::int AS "errorReceipts",
    count(*) FILTER (WHERE attempt>1)::int AS "retryReceipts",
    count(input_tokens)::int AS "receiptsWithInputTokens",sum(input_tokens)::float8 AS "observedInputTokens",
    count(output_tokens)::int AS "receiptsWithOutputTokens",sum(output_tokens)::float8 AS "observedOutputTokens"
    FROM app_private.ai_call_receipts WHERE dispatched_at>=${recent} GROUP BY provider,phase ORDER BY provider,phase`)
  ).rows;
  const outcomes = (
    await db.query(`SELECT count(*)::int AS recorded,
    count(*) FILTER (WHERE rag_status='SUPPORTED')::int AS supported,
    count(*) FILTER (WHERE rag_status='PROVIDER_UNAVAILABLE')::int AS "providerUnavailable",
    count(*) FILTER (WHERE rag_status='NO_EVIDENCE')::int AS "noEvidence"
    FROM app.feedbacks WHERE created_at>=${recent}`)
  ).rows[0];
  return {
    status: rows.length ? 'observed' : 'no-evidence',
    windowHours: 24,
    receiptsByProviderAndPhase: rows,
    helpOutcomesLast24h: outcomes,
    providerQuotaRemaining: null,
    region: null,
    billedCost: null,
  };
}

function phaseKey(phase, round) {
  return round === 1 ? phase : phase + ':content-retry';
}

export function recordedHelpPhase({ receiptKeys, contentRound = 1, ...row }) {
  const logicalKey = phaseKey(row.phase, contentRound);
  return {
    ...row,
    contentRound,
    logicalKey,
    hasReceipt: receiptKeys.includes(logicalKey),
  };
}

export function publicHelpReceipt({ logicalKey, ...row }) {
  const { phase } = row;
  const contentRound =
    logicalKey === phase
      ? 1
      : phase !== 'EMBEDDING' && logicalKey === phaseKey(phase, 2)
        ? 2
        : null;
  // Older diagnostic receipts can have arbitrary keys. Output only the known
  // phase identifiers, never operator-entered text from a historical ledger.
  return { ...row, contentRound, logicalKey: contentRound ? logicalKey : null };
}

async function traceAttempt(db, attemptId) {
  const selector = attemptId
    ? 'explicit'
    : 'latest-with-help-else-latest-confirmed';
  const record = (
    await db.query(
      `SELECT a.id AS "attemptId", a.execution_id AS "executionId",r.request_id AS "requestId",
     r.admitted_at AS "admittedAt",a.submitted_at AS "committedAt",
     round(extract(epoch FROM (a.submitted_at-r.admitted_at))*1000)::float8 AS "admissionToCommitMs",
     r.cleanup_verified AS "cleanupVerified", a.technical_result->>'diagnosisCode' AS diagnosis,
     (a.technical_result->>'runtimeMs')::float8 AS "runtimeMs",(a.technical_result->>'outputBytes')::int AS "publicOutputBytes",
     (a.technical_result->>'outputTruncated')::boolean AS "outputTruncated",
     (r.limits_snapshot->>'memoryBytes')::int AS "memoryLimitBytes",(r.limits_snapshot->>'runtimeMs')::int AS "runtimeLimitMs",
     (r.limits_snapshot->>'outputBytes')::int AS "outputLimitBytes"
     FROM app.attempts a JOIN app_private.submission_reservations r ON (r.id,r.organization_id)=(a.execution_id,a.organization_id)
     WHERE $1::uuid IS NULL OR a.id=$1
     ORDER BY EXISTS (SELECT 1 FROM app.feedback_requests h WHERE h.attempt_id=a.id) DESC,a.submitted_at DESC,a.id LIMIT 1`,
      [attemptId ?? null],
    )
  ).rows[0];
  if (!record)
    return { status: 'no-evidence', selector, attemptId: attemptId ?? null };
  if (!diagnosis.includes(record.diagnosis)) record.diagnosis = null;
  const help = (
    await db.query(
      `SELECT h.id AS "jobId",h.correlation_id AS "requestId",h.lifecycle_status AS state,
    h.requested_at AS "requestedAt",h.completed_at AS "completedAt",f.id AS "feedbackId",f.rag_status AS "ragStatus",
    round(extract(epoch FROM (h.completed_at-h.requested_at))*1000)::float8 AS "durationMs"
    FROM app.feedback_requests h LEFT JOIN app.feedbacks f ON f.request_id=h.id
    WHERE h.attempt_id=$1 ORDER BY h.requested_at DESC,h.id DESC LIMIT 6`,
      [record.attemptId],
    )
  ).rows;
  const helpTruncated = help.length > 5;
  const shown = help.slice(0, 5),
    jobs = shown.map((h) => h.jobId);
  const calls = (
    await db.query(
      `SELECT help_request_id AS "jobId",id AS "receiptId",provider,phase,logical_key AS "logicalKey",state,outcome,attempt AS "dispatchAttempt",
    dispatched_at AS "dispatchedAt",round(extract(epoch FROM (settled_at-dispatched_at))*1000)::float8 AS "durationMs",
    input_tokens::float8 AS "inputTokens",output_tokens::float8 AS "outputTokens"
    FROM app_private.ai_call_receipts WHERE help_request_id=ANY($1::uuid[]) ORDER BY dispatched_at DESC,id LIMIT 41`,
      [jobs],
    )
  ).rows;
  // Older installations only have the first checkpoint per phase. Inspect the
  // schema without reading the checkpoint's private response or vector.
  const {
    rows: [schema],
  } = await db.query(
    `SELECT EXISTS (SELECT 1 FROM pg_attribute WHERE attrelid='app_private.help_calls'::regclass
     AND attname='content_round' AND NOT attisdropped) AS "hasRounds"`,
  );
  const roundColumn = schema.hasRounds ? 'h.content_round' : '1::integer';
  const phaseCoverage = (
    await db.query(
      `SELECT h.request_id AS "jobId",h.phase,h.state,${roundColumn} AS "contentRound",
    ARRAY(SELECT r.logical_key FROM app_private.ai_call_receipts r WHERE r.help_request_id=h.request_id AND r.phase=h.phase
      AND r.attempt=1 AND r.logical_key IN (h.phase,h.phase||':content-retry')) AS "receiptKeys"
    FROM app_private.help_calls h WHERE h.request_id=ANY($1::uuid[]) ORDER BY h.request_id,h.phase,"contentRound"`,
      [jobs],
    )
  ).rows;
  const materials = (
    await db.query(
      `SELECT DISTINCT ref.request_id AS "helpJobId",j.id AS "materialJobId",j.correlation_id AS "requestId",
    j.lifecycle_status AS state FROM app.feedback_source_refs ref JOIN app.source_chunks c ON c.id=ref.chunk_id
    JOIN app.material_jobs j ON j.generation_id=c.generation_id AND j.organization_id=ref.organization_id
    WHERE ref.request_id=ANY($1::uuid[]) ORDER BY 1,2 LIMIT 26`,
      [jobs],
    )
  ).rows;
  return {
    status: 'observed',
    selector,
    ...record,
    clientEndToEndMs: null,
    help: shown,
    helpTruncated,
    providerReceipts: calls.slice(0, 40).map(publicHelpReceipt),
    recordedHelpPhases: phaseCoverage.map(recordedHelpPhase),
    receiptsTruncated: calls.length > 40,
    citedMaterialJobs: materials.slice(0, 25),
    materialJobsTruncated: materials.length > 25,
  };
}

async function leftover(trace, dockerOptions) {
  if (trace.status !== 'observed')
    return { status: 'no-evidence', matchingContainers: null };
  try {
    const result = await command(
      [
        'ps',
        '-aq',
        '--filter',
        'label=' + OWNER_LABEL,
        '--filter',
        'label=org.alunza.execution=' + trace.executionId,
      ],
      dockerOptions,
    );
    assert.ok(!result.stopped && result.code === 0);
    const ids = result.stdout.trim() ? result.stdout.trim().split(/\s+/) : [];
    assert.ok(ids.every((value) => /^[a-f0-9]{12,64}$/.test(value)));
    return { status: 'observed', matchingContainers: ids.length };
  } catch {
    return { status: 'unavailable', matchingContainers: null };
  }
}

async function databaseSnapshot(target, state, attemptId) {
  let client;
  let stage = 'runtime';
  try {
    assertRuntimeTarget(state, target);
    stage = 'docker-binding';
    const dockerOptions = await databaseOwner(target);
    stage = 'connection';
    client = new pg.Client({
      connectionString: state.migrationUrl,
      connectionTimeoutMillis: 2000,
      statement_timeout: 2500,
      query_timeout: 3500,
      idle_in_transaction_session_timeout: 5000,
      application_name: 'alunza_local_readonly_observation',
    });
    client.on('error', () => {});
    await client.connect();
    stage = 'query';
    await client.query(
      'BEGIN TRANSACTION ISOLATION LEVEL REPEATABLE READ READ ONLY',
    );
    const queues = await queueMetrics(client),
      runner = await runnerMetrics(client),
      usage = await usageMetrics(client),
      trace = await traceAttempt(client, attemptId);
    await client.query('COMMIT');
    const selectedExecutionContainers = await leftover(trace, dockerOptions);
    return {
      status: 'available',
      observations: {
        queues,
        runner,
        usage,
        trace,
        selectedExecutionContainers,
      },
    };
  } catch {
    return { status: 'unavailable', reason: stage, observations: null };
  } finally {
    await client?.end().catch(() => {});
  }
}

export async function collectLocalOperations(
  { target, state, attemptId },
  deps = {},
) {
  assert.ok(
    [localDemoTarget, submitVerificationTarget].includes(target),
    'LOCAL_OPERATIONS_WRONG_TARGET',
  );
  assert.ok(
    attemptId === undefined || id(attemptId),
    'LOCAL_OPERATIONS_INVALID_ATTEMPT',
  );
  if (state) assertRuntimeTarget(state, target);
  const observedAt = new Date().toISOString();
  const [web, apiLive, apiReady, auth, database] = await Promise.all([
    probe(target.webUrl + '/acceso', false, deps.fetch),
    probe(target.apiUrl + '/health/live', true, deps.fetch),
    probe(target.apiUrl + '/health/ready', true, deps.fetch),
    probe(target.authUrl + '/auth/v1/.well-known/jwks.json', false, deps.fetch),
    (deps.databaseSnapshot ?? databaseSnapshot)(target, state, attemptId),
  ]);
  return {
    schemaVersion: 1,
    projectId: target.projectId,
    observedAt,
    finishedAt: new Date().toISOString(),
    health: { web, apiLive, apiReady, auth },
    database,
  };
}

if (
  process.argv[1] &&
  import.meta.url === pathToFileURL(resolve(process.argv[1])).href
) {
  try {
    const options = parseOperationsArgs(process.argv.slice(2));
    const ctx = context(join(root, localDemoWorkspaceDirectory), 'local-demo');
    const state = await readState(ctx).catch(() => null);
    const result = await collectLocalOperations({
      target: localDemoTarget,
      state,
      ...options,
    });
    console.log(JSON.stringify(result, null, 2));
    if (
      result.database.status !== 'available' ||
      Object.values(result.health).some((p) => p.status !== 'available')
    )
      process.exitCode = 2;
  } catch {
    console.error('LOCAL_OPERATIONS_INVALID_INPUT');
    process.exitCode = 1;
  }
}
