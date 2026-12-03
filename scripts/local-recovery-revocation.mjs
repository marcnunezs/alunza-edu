import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { createClient } from '@supabase/supabase-js';
import { meResponseSchema, errorResponseSchema } from '@alunza/contracts';
import pg from 'pg';
import { root } from './local.mjs';
import {
  assertRecoveryCheckState,
  createDemoRequester,
} from './local-demo-check.mjs';
import { assertRecoveryDatabaseOwner } from './local-recovery-runtime.mjs';

// One access token probes the active, disabled and restored fixture on the
// disposable clone. The privileged connection is bound to that clone's owner.
export async function verifyRestoredRevocation(state, owner) {
  const target = assertRecoveryCheckState(state);
  await assertRecoveryDatabaseOwner(target.projectId, owner);
  const { users } = JSON.parse(
    await readFile(join(root, 'fixtures/foundation/identity.json'), 'utf8'),
  );
  const student = users[2];
  assert.equal(student.role, 'STUDENT', 'RECOVERY_REVOCATION_STUDENT');
  const auth = createClient(target.authUrl, state.publishableKey, {
    auth: { autoRefreshToken: false, persistSession: false },
  });
  const { data, error } = await auth.auth.signInWithPassword({
    email: student.email,
    password: state.fixturePassword,
  });
  assert.ok(
    !error && data.session && data.user.id === student.id,
    'RECOVERY_REVOCATION_LOGIN',
  );
  const request = createDemoRequester(
    new Map([['student', data.session.access_token]]),
    true,
    fetch,
    target,
  );
  const statuses = [];
  const onStatus = (status) => statuses.push(status);
  const allowed = async () =>
    assert.equal(
      (await request('student', '/me', { schema: meResponseSchema, onStatus }))
        .data.id,
      student.id,
    );
  await allowed();
  const database = new pg.Client({ connectionString: state.migrationUrl });
  await database.connect();
  const setState = async (before, after) => {
    const result = await database.query(
      'UPDATE app.profiles SET account_state=$3 WHERE id=$1 AND account_state=$2',
      [student.id, before, after],
    );
    assert.equal(result.rowCount, 1, 'RECOVERY_REVOCATION_PROFILE_STATE');
  };
  try {
    await setState('ACTIVE', 'DISABLED');
    try {
      const denied = await request('student', '/me', {
        expected: [403],
        schema: errorResponseSchema,
        onStatus,
      });
      assert.equal(
        denied.error.code,
        'ACCOUNT_INACTIVE',
        'RECOVERY_REVOCATION_ERROR',
      );
    } finally {
      await setState('DISABLED', 'ACTIVE');
    }
    await allowed();
    return {
      role: 'STUDENT',
      route: '/api/v1/me',
      statuses,
      deniedCode: 'ACCOUNT_INACTIVE',
    };
  } finally {
    await database.end();
  }
}
