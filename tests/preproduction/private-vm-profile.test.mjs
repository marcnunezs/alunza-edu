import { expect, jest, test } from '@jest/globals';
import {
  ctx,
  assertRetainedData,
  planSlotMigration,
  finishDatabase,
  reserveNewProfile,
} from '../integration/private-vm-profile.mjs';

const empty = { containers: [], volumes: [], networks: [] };

test('el instalador aplica solo la migración de cupos y permite reintentos', () => {
  const base = '20261118020356';
  const target = '20261129192952';
  const files = [base + '_previous.sql'];
  const uploaded = [...files, target + '_practice_local_vm_host_slots.sql'];
  expect(planSlotMigration(files, [base])).toBe(true);
  expect(planSlotMigration(uploaded, [base])).toBe(true);
  expect(planSlotMigration(uploaded, [base, target])).toBe(false);
  expect(() =>
    planSlotMigration([...files, '20261201000000_extra.sql'], [base]),
  ).toThrow('PROFILE_UNEXPECTED_MIGRATIONS');
  expect(() => planSlotMigration(files, [base, '20261201000000'])).toThrow(
    'PROFILE_UNEXPECTED_MIGRATIONS',
  );
  expect(() =>
    planSlotMigration([...files, target + '_other.sql'], [base]),
  ).toThrow('PROFILE_MIGRATION_NAME');
});

test('un puerto ocupado deja el perfil libre para el siguiente intento', async () => {
  const checks = {
    fileExists: jest.fn().mockResolvedValue(false),
    available: jest.fn((port) => port !== ctx.apiPort),
    mark: jest.fn(),
  };
  await expect(reserveNewProfile(empty, checks)).rejects.toThrow(
    'PROFILE_PORT_OCCUPIED',
  );
  expect(checks.mark).not.toHaveBeenCalled();
  checks.available.mockResolvedValue(true);
  await expect(reserveNewProfile(empty, checks)).resolves.toBe('initializing');
  expect(checks.mark).toHaveBeenCalledTimes(1);
});

test.each(['containers', 'volumes', 'networks'])(
  'un recurso existente en %s impide reservar el perfil',
  async (kind) => {
    const checks = {
      fileExists: () => false,
      available: jest.fn(),
      mark: jest.fn(),
    };
    await expect(
      reserveNewProfile({ ...empty, [kind]: ['existente'] }, checks),
    ).rejects.toThrow('PROFILE_RESOURCE_ALREADY_EXISTS');
    expect(checks.available).not.toHaveBeenCalled();
    expect(checks.mark).not.toHaveBeenCalled();
  },
);

const operations = () => ({
  fixtureReady: jest.fn(),
  migrate: jest.fn(),
  seed: jest.fn(),
  savePhase: jest.fn(),
});

test('el intento posterior a un fallo de seed retoma el último paso completo', async () => {
  const ops = operations();
  ops.seed.mockRejectedValueOnce(new Error('fallo de fixture'));
  await expect(finishDatabase('initializing', {}, ops)).rejects.toThrow(
    'fallo de fixture',
  );
  expect(ops.savePhase.mock.calls).toEqual([['migrated']]);
  await finishDatabase('migrated', {}, ops);
  expect(ops.migrate).toHaveBeenCalledTimes(1);
  expect(ops.seed).toHaveBeenCalledTimes(2);
  expect(ops.savePhase.mock.calls).toEqual([['migrated'], ['ready']]);
});

test('los perfiles ya listos conservan los datos y las contraseñas del fixture', async () => {
  const ops = operations();
  const state = {};
  ops.fixtureReady.mockResolvedValue(true);
  await finishDatabase('legacy', state, ops);
  await finishDatabase('ready', state, ops);
  expect(ops.fixtureReady).toHaveBeenCalledTimes(1);
  expect(ops.migrate).not.toHaveBeenCalled();
  expect(ops.seed).not.toHaveBeenCalled();
  expect(ops.savePhase.mock.calls).toEqual([['ready']]);
});

test('un fallo al registrar el fixture terminado no lo vuelve a sembrar', async () => {
  const ops = operations();
  ops.fixtureReady.mockResolvedValue(true);
  await finishDatabase('migrated', {}, ops);
  expect(ops.seed).not.toHaveBeenCalled();
  expect(ops.savePhase.mock.calls).toEqual([['ready']]);
});

test('rechaza recrear volúmenes o credenciales de una base ya inicializada', () => {
  const state = {
    projectId: ctx.projectId,
    authUrl: ctx.authUrl,
    migrationUrl: `postgresql://postgres@127.0.0.1:${ctx.dbPort}/postgres`,
    fixturePassword: 'a'.repeat(32),
    applicationPassword: 'a'.repeat(64),
  };
  const volumes = ['db', 'storage'].map(
    (name) => `supabase_${name}_${ctx.projectId}`,
  );
  expect(() => assertRetainedData('ready', state, volumes)).not.toThrow();
  for (const name of volumes) {
    expect(() => assertRetainedData('ready', state, [name])).toThrow(
      'PROFILE_RETAINED_VOLUME_MISSING',
    );
  }
  expect(() => assertRetainedData('ready', null, volumes)).toThrow(
    'PROFILE_RUNTIME_MISSING',
  );
});
