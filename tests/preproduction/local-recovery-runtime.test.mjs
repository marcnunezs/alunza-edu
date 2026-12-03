import { describe, expect, test } from '@jest/globals';
import {
  recoveryContainerSpec,
  assertRecoveryDatabaseOwner,
  recoveryTarget,
  restoredRuntimeState,
} from '../../scripts/local-recovery-runtime.mjs';
import { verifyRestoredRevocation } from '../../scripts/local-recovery-revocation.mjs';
import {
  localDemoTarget,
  evaluationTarget,
} from '../../scripts/local-target.mjs';

const target = recoveryTarget('alunza-recovery-123456789abc');
const image = 'sha256:' + 'a'.repeat(64);
const recipe = {
  image,
  Env: [
    'API_EXTERNAL_URL=http://127.0.0.1:18421/auth/v1',
    'GOTRUE_SITE_URL=http://localhost:3300',
  ],
  Cmd: null,
  Entrypoint: ['sh', '-c', 'resolve supabase_db_alunza-edu-laboratorio-demo'],
  Healthcheck: { Test: ['CMD', 'true'] },
};
const origin = {
  ...localDemoTarget,
  migrationUrl: 'postgresql://postgres:fixture@127.0.0.1:18422/postgres',
  fixturePassword: 'fixture',
  applicationPassword: 'fixture',
};

describe('isolated local recovery runtime', () => {
  test('rejects the DEMO profile, DEMO database port and an invalid restore owner before testing revocation', async () => {
    const owner = 'a'.repeat(32);
    await expect(verifyRestoredRevocation(origin, owner)).rejects.toThrow(
      'RECOVERY_PROJECT_INVALID',
    );
    const state = restoredRuntimeState(origin, target);
    await expect(
      verifyRestoredRevocation(
        { ...state, migrationUrl: origin.migrationUrl },
        owner,
      ),
    ).rejects.toThrow('LOCAL_DEMO_WRONG_RECOVERY_TARGET');
    await expect(
      assertRecoveryDatabaseOwner(target.projectId, 'wrong-owner'),
    ).rejects.toThrow('RECOVERY_VOLUME_OWNER_REQUIRED');
  });
  test('retains tenant, bucket, key and signing material when their content resembles an origin', () => {
    const data = [
      'TENANT_ID',
      'GLOBAL_S3_BUCKET',
      'S3_PROTOCOL_PREFIX',
      'JWT_SECRET',
      'GOTRUE_JWT_KEYS',
    ].map(
      (key) => key + '=supabase_db_alunza-edu-laboratorio-demo/localhost:18421',
    );
    const env = [
      ...data,
      'GOTRUE_JWT_ISSUER=http://127.0.0.1:18421/auth/v1',
      'DATABASE_URL=postgresql://credential@supabase_db_alunza-edu-laboratorio-demo/postgres',
      'KONG_PORT_MAPS=18421:8000',
    ];
    const spec = recoveryContainerSpec(
      'storage',
      { ...recipe, Env: env },
      target,
      'owner',
    );
    expect(spec.Env).toEqual([
      ...data,
      'GOTRUE_JWT_ISSUER=http://127.0.0.1:20421/auth/v1',
      'DATABASE_URL=postgresql://credential@supabase_db_' +
        target.projectId +
        '/postgres',
      'KONG_PORT_MAPS=20421:8000',
    ]);
  });
  test.each([
    localDemoTarget.projectId,
    evaluationTarget.projectId,
    'alunza-recovery-../db',
    'alunza-recovery-123',
    'alunza-recovery-123456789ABC',
  ])('rejects non-recovery identity %s', (name) => {
    expect(() => recoveryTarget(name)).toThrow('RECOVERY_PROJECT_INVALID');
  });
  test('binds only the recovery database and gateway to explicit IPv4 loopback ports', () => {
    const describe = (role) =>
      recoveryContainerSpec(role, recipe, target, 'owner');
    expect(describe('db').HostConfig.PortBindings).toEqual({
      '5432/tcp': [{ HostIp: '127.0.0.1', HostPort: '20422' }],
    });
    expect(describe('kong').HostConfig.PortBindings).toEqual({
      '8000/tcp': [{ HostIp: '127.0.0.1', HostPort: '20421' }],
    });
    for (const role of ['rest', 'auth', 'storage'])
      expect(describe(role).HostConfig.PortBindings).toEqual({});
    expect(describe('db').HostConfig.Mounts[0].Source).toBe(
      'supabase_db_' + target.projectId,
    );
    expect(describe('storage').HostConfig.Mounts[0].Source).toBe(
      'supabase_storage_' + target.projectId,
    );
    expect(describe('db').HostConfig.NetworkMode).toBe(target.projectId);
    expect(describe('kong').Labels['com.alunza.recovery.owner']).toBe('owner');
  });
  test('reconstructs the service from its immutable local image and scopes the entrypoint and URLs', () => {
    const spec = recoveryContainerSpec(
      'auth',
      {
        ...recipe,
        HostConfig: { Privileged: true },
        Labels: { 'com.alunza.recovery.owner': 'other' },
      },
      target,
      'owner',
    );
    expect(spec.Env).toEqual([
      'API_EXTERNAL_URL=http://127.0.0.1:20421/auth/v1',
      'GOTRUE_SITE_URL=http://localhost:3330',
    ]);
    expect(spec.Entrypoint[2]).toContain('supabase_db_' + target.projectId);
    expect(spec.HostConfig.Privileged).toBeUndefined();
    expect(spec.HostConfig.Mounts).toEqual([]);
    expect(spec.Labels['com.alunza.recovery.owner']).toBe('owner');
    expect(() =>
      recoveryContainerSpec(
        'auth',
        { ...recipe, image: 'latest' },
        target,
        'owner',
      ),
    ).toThrow();
    expect(() =>
      recoveryContainerSpec(
        'auth',
        recipe,
        { ...target, dbPort: 18422 },
        'owner',
      ),
    ).toThrow();
  });
  test('preserves fixture identity and uses only the recovery API, Auth and DB', () => {
    const state = restoredRuntimeState(origin, target);
    expect(state.projectId).toBe(target.projectId);
    expect(state.authUrl).toBe('http://127.0.0.1:20421');
    expect(new URL(state.migrationUrl).port).toBe('20422');
    expect(state.fixturePassword).toBe(origin.fixturePassword);
    expect(() =>
      restoredRuntimeState(
        { ...origin, projectId: evaluationTarget.projectId },
        target,
      ),
    ).toThrow();
  });
});
