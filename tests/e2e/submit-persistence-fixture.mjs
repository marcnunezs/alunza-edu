import assert from 'node:assert/strict';
import { createHash, randomUUID } from 'node:crypto';
import { appendFileSync, writeFileSync } from 'node:fs';
import { readFile } from 'node:fs/promises';
import { isAbsolute } from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import { env } from 'node:process';
import pg from 'pg';
import { run } from '../../scripts/local.mjs';
import {
  assertRuntimeTarget,
  submitVerificationTarget,
} from '../../scripts/local-target.mjs';

const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const phases = ['embedding', 'generation', 'review'];

// Both processes receive a fresh, private path from the TEST launcher. A call
// is counted at provider entry even if it throws or no SQL receipt is committed.
export function countSubmitHelpCalls(baseFactory, counterPath) {
  assert.ok(isAbsolute(counterPath));
  writeFileSync(counterPath, 'READY\n', { flag: 'wx', mode: 0o600 });
  const count = (phase) => appendFileSync(counterPath, phase + '\n');
  return async (...args) => {
    const providers = await baseFactory(...args);
    assert.ok(providers, 'SUBMIT_TEST_PROVIDER_REQUIRED');
    return {
      ...providers,
      embeddings: {
        ...providers.embeddings,
        embed: (...input) => {
          count('embedding');
          return providers.embeddings.embed(...input);
        },
      },
      generation: {
        ...providers.generation,
        generate: (...input) => {
          count('generation');
          return providers.generation.generate(...input);
        },
      },
      verification: {
        ...providers.verification,
        verify: (...input) => {
          count('review');
          return providers.verification.verify(...input);
        },
      },
    };
  };
}

export async function readSubmitHelpCalls(counterPath) {
  assert.ok(isAbsolute(counterPath));
  const [header, ...entries] = (await readFile(counterPath, 'utf8'))
    .trimEnd()
    .split('\n');
  assert.equal(header, 'READY', 'SUBMIT_TEST_COUNTER_INVALID');
  const calls = { embedding: 0, generation: 0, review: 0 };
  for (const phase of entries) {
    assert.ok(phases.includes(phase), 'SUBMIT_TEST_COUNTER_INVALID');
    calls[phase]++;
  }
  return calls;
}

export function publicSubmitFacts(row) {
  return {
    reservations: row.reservations,
    staged: row.staged,
    attempts: row.attempts,
    privateResults: row.privateResults,
    submittedEvents: row.submittedEvents,
    completedEvents: row.completedEvents,
    helpRequests: row.helpRequests,
    helpDispatches: row.helpDispatches,
    providerCalls: Object.fromEntries(
      phases.map((phase) => [phase, row.providerCalls[phase]]),
    ),
    faultHits: row.faultHits,
    attemptId: row.attemptId,
    executionId: row.executionId,
    diagnosisCode: row.diagnosisCode,
    codeMatches: row.codeMatches,
  };
}

export async function assertSubmitDatabase(state) {
  const target = submitVerificationTarget;
  assertRuntimeTarget(state, target);
  const { stdout } = await run('docker', [
    'inspect',
    '--format',
    '{"running":{{.State.Running}},"labels":{{json .Config.Labels}},"ports":{{json .NetworkSettings.Ports}}}',
    'supabase_db_' + target.projectId,
  ]);
  const container = JSON.parse(stdout);
  assert.ok(
    container.running &&
      container.labels['com.supabase.cli.project'] === target.projectId &&
      container.ports['5432/tcp']?.some(
        (b) =>
          b.HostPort === String(target.dbPort) &&
          ['0.0.0.0', '127.0.0.1'].includes(b.HostIp),
      ),
    'SUBMIT_DATABASE_OWNER_MISMATCH',
  );
}

export async function createSubmitPersistenceHarness(
  state,
  counterPath = env.ALUNZA_SUBMIT_COUNTER_PATH,
) {
  await assertSubmitDatabase(state);
  await readSubmitHelpCalls(counterPath);
  const db = new pg.Client({ connectionString: state.migrationUrl });
  await db.connect();
  const name = 'submit_fault_' + randomUUID().replaceAll('-', '');
  const sequence = 'app_private.' + name + '_hits';
  let scope;

  async function transaction(action) {
    await db.query('BEGIN');
    try {
      const result = await action();
      await db.query('COMMIT');
      return result;
    } catch (error) {
      await db.query('ROLLBACK');
      throw error;
    }
  }

  async function arm({ organizationId, studentId, activityExerciseId, code }) {
    assert.ok(
      !scope &&
        typeof code === 'string' &&
        Buffer.byteLength(code) > 0 &&
        Buffer.byteLength(code) <= 65536,
      'SUBMIT_TEST_SCOPE_INVALID',
    );
    for (const id of [organizationId, studentId, activityExerciseId])
      assert.match(id, uuid);
    const hash = createHash('sha256').update(code).digest('hex');
    const parameters = [organizationId, studentId, activityExerciseId, hash];
    const baseline = await readSubmitHelpCalls(counterPath);
    await transaction(async () => {
      const fresh = await db.query(
        `SELECT ae.id FROM app.activity_exercises ae
          WHERE ae.organization_id=$1 AND ae.id=$3
          AND NOT EXISTS (SELECT 1 FROM app_private.submission_reservations
            WHERE organization_id=$1 AND student_id=$2 AND activity_exercise_id=$3)`,
        parameters.slice(0, 3),
      );
      assert.equal(fresh.rowCount, 1, 'SUBMIT_TEST_REQUIRES_FRESH_ASSIGNMENT');
      // Fail after attempts, results and both events were written. All are in
      // the same transaction. Only nextval survives rollback to prove the fault fired.
      await db.query(`CREATE SEQUENCE ${sequence}`);
      await db.query(`GRANT USAGE ON SEQUENCE ${sequence} TO alunza_identity`);
      await db.query(`CREATE FUNCTION app_private.${name}() RETURNS trigger
        LANGUAGE plpgsql SET search_path=pg_catalog AS $$ BEGIN
          PERFORM nextval('${sequence}'::regclass);
          RAISE EXCEPTION USING ERRCODE='P0001', MESSAGE='SUBMIT_TEST_COMMIT_FAULT';
        END $$`);
      // Only UUIDs validated above, a SHA-256 digest, and our generated name are interpolated.
      await db.query(`CREATE TRIGGER ${name} AFTER UPDATE ON app_private.submission_reservations
        FOR EACH ROW WHEN (NEW.lifecycle_status='COMPLETED' AND OLD.lifecycle_status<>'COMPLETED'
          AND NEW.organization_id='${organizationId}'::uuid AND NEW.student_id='${studentId}'::uuid
          AND NEW.activity_exercise_id='${activityExerciseId}'::uuid AND NEW.attempt_number=1
          AND NEW.code_hash='${hash}') EXECUTE FUNCTION app_private.${name}()`);
    });
    scope = { parameters, baseline };
    return null;
  }

  async function facts() {
    assert.ok(scope, 'SUBMIT_TEST_SCOPE_REQUIRED');
    // Read a single MVCC snapshot. Scope by learner and assignment, not by key
    // or code, so a duplicate with a new identity is visible.
    const {
      rows: [row],
    } = await db.query(
      `
      WITH reservations AS (SELECT s.*,k.key FROM app_private.submission_reservations s
        JOIN app.operation_keys k ON k.id=s.operation_id
        WHERE s.organization_id=$1 AND s.student_id=$2 AND s.activity_exercise_id=$3),
      attempts AS (SELECT * FROM app.attempts WHERE organization_id=$1 AND student_id=$2 AND activity_exercise_id=$3),
      events AS (SELECT e.event_type FROM app_private.attempt_events e JOIN attempts a ON a.id=e.attempt_id),
      help AS (SELECT h.id FROM app.feedback_requests h WHERE h.organization_id=$1 AND h.student_id=$2)
      SELECT (SELECT count(*)::int FROM reservations) AS reservations,
        (SELECT count(*)::int FROM reservations WHERE staged_result IS NOT NULL) AS staged,
        (SELECT count(*)::int FROM attempts) AS attempts,
        (SELECT count(*)::int FROM app_private.attempt_results r JOIN attempts a ON a.id=r.attempt_id) AS "privateResults",
        (SELECT count(*)::int FROM events WHERE event_type='ATTEMPT_SUBMITTED') AS "submittedEvents",
        (SELECT count(*)::int FROM events WHERE event_type='EXECUTION_COMPLETED') AS "completedEvents",
        (SELECT count(*)::int FROM help) AS "helpRequests",
        (SELECT count(*)::int FROM app_private.help_calls c JOIN help h ON h.id=c.request_id) AS "helpDispatches",
        (SELECT CASE WHEN is_called THEN last_value::int ELSE 0 END FROM ${sequence}) AS "faultHits",
        (SELECT id FROM attempts ORDER BY attempt_number LIMIT 1) AS "attemptId",
        (SELECT id FROM reservations ORDER BY attempt_number LIMIT 1) AS "executionId",
        (SELECT key FROM reservations ORDER BY attempt_number LIMIT 1) AS "operationKey",
        (SELECT technical_result->>'diagnosisCode' FROM attempts ORDER BY attempt_number LIMIT 1) AS "diagnosisCode",
        (SELECT bool_and(encode(sha256(convert_to(code,'UTF8')),'hex')=$4) FROM attempts) AS "codeMatches"
    `,
      scope.parameters,
    );
    const calls = await readSubmitHelpCalls(counterPath);
    row.providerCalls = Object.fromEntries(
      phases.map((phase) => [phase, calls[phase] - scope.baseline[phase]]),
    );
    return row;
  }

  async function release() {
    const before = await facts();
    assert.ok(
      before.faultHits >= 1 &&
        before.reservations === 1 &&
        before.staged === 1 &&
        before.attempts === 0,
      'SUBMIT_TEST_EXPECTED_FAILED_COMMIT',
    );
    await transaction(async () => {
      await db.query(
        `DROP TRIGGER ${name} ON app_private.submission_reservations`,
      );
      const expired = await db.query(
        `UPDATE app_private.submission_reservations
        SET lease_until=clock_timestamp()-interval '1 second' WHERE id=$1 AND lifecycle_status<>'COMPLETED'`,
        [before.executionId],
      );
      assert.equal(expired.rowCount, 1);
    });
    // The real reconciler ticks every 15 s; allow it to consume the staged
    // result before the browser repeats the original key. Never finish it here.
    const deadline = Date.now() + 30_000;
    while (Date.now() < deadline) {
      const { rows } = await db.query(
        'SELECT lifecycle_status FROM app_private.submission_reservations WHERE id=$1',
        [before.executionId],
      );
      if (rows[0]?.lifecycle_status === 'COMPLETED') return null;
      await delay(250);
    }
    throw new Error('SUBMIT_TEST_RECONCILIATION_TIMEOUT');
  }

  async function cleanup() {
    if (scope) {
      await transaction(async () => {
        await db.query(
          `DROP TRIGGER IF EXISTS ${name} ON app_private.submission_reservations`,
        );
        await db.query(`DROP FUNCTION app_private.${name}()`);
        await db.query(`DROP SEQUENCE ${sequence}`);
      });
      scope = undefined;
    }
    return null;
  }

  return {
    tasks: {
      'submit:arm': arm,
      'submit:facts': facts,
      'submit:release': release,
      'submit:cleanup': cleanup,
    },
    async close() {
      try {
        await cleanup();
      } finally {
        await db.end();
      }
    },
  };
}
