import { describe, expect, test } from '@jest/globals';
import { basename, dirname, join, resolve } from 'node:path';
import { createHash, randomBytes } from 'node:crypto';
import { mkdir, realpath, rmdir, writeFile, unlink } from 'node:fs/promises';
import {
  parseRecoveryArgs,
  verifyRestoration,
} from '../../scripts/local-recovery.mjs';
import {
  assertLocalDockerEndpoint,
  recoveryWalFiles,
  recoveryBackupDirectory,
  recoveryVolumeNames,
  validateRecoveryManifest,
  verifyRecoveryBackup,
  restoreDemoBackup,
  removeRecoveryVolumes,
} from '../../scripts/local-recovery-backup.mjs';

const id = '0123456789ab';
const digest = 'a'.repeat(64);
const project = 'alunza-recovery-' + id;
const files = [
  'base.tar.gz',
  'backup_label',
  'wal.tar.gz',
  'storage.tar.gz',
  'runtime.json',
  'services.json',
  'signing_keys.json',
  'config.toml',
  'three-role-snapshot.json',
];
const manifest = {
  version: 1,
  backupId: id,
  source: 'alunza-edu-laboratorio-demo',
  databaseImage: 'sha256:' + digest,
  storageImage: 'sha256:' + digest,
  commit: 'b'.repeat(40),
  sourceDigest: digest,
  wal: { startLsn: '0/123A', endLsn: '0/FFFF', segments: 1 },
  files: Object.fromEntries(files.map((name) => [name, digest])),
};

describe('local physical demo backup', () => {
  test('rejects an altered archive and an altered manifest before accessing Docker', async () => {
    const backupId = randomBytes(6).toString('hex');
    const dir = recoveryBackupDirectory(backupId);
    const parent = dirname(dir);
    await mkdir(parent, { recursive: true, mode: 0o700 });
    expect(resolve(await realpath(parent))).toBe(resolve(parent));
    await mkdir(dir, { mode: 0o700 });
    const hash = (text) => createHash('sha256').update(text).digest('hex');
    const previousHost = process.env.DOCKER_HOST;
    try {
      process.env.DOCKER_HOST = 'invalid-unit-test-host';
      const hashes = {};
      for (const file of files) {
        const bytes = 'fixture-only-' + file;
        hashes[file] = hash(bytes);
        await writeFile(join(dir, file), bytes, { flag: 'wx' });
      }
      const listed = { ...manifest, backupId, files: hashes };
      const bytes = JSON.stringify(listed);
      await writeFile(join(dir, 'manifest.json'), bytes, { flag: 'wx' });
      await writeFile(join(dir, 'manifest.sha256'), hash(bytes), {
        flag: 'wx',
      });
      await expect(verifyRecoveryBackup(backupId)).resolves.toEqual(listed);
      const rejected = await verifyRestoration({
        backupId,
        exactCandidate: true,
      });
      try {
        expect(rejected.status).toBe('failed');
        expect(rejected.failures).toEqual([
          {
            stage: 'integridad del respaldo',
            code: 'RECOVERY_EXACT_CANDIDATE_MISMATCH',
          },
        ]);
      } finally {
        await unlink(rejected.report);
      }
      await writeFile(join(dir, 'storage.tar.gz'), 'changed object');
      await expect(restoreDemoBackup(backupId, id)).rejects.toThrow(
        'RECOVERY_BACKUP_INTEGRITY_storage.tar.gz',
      );
      await writeFile(
        join(dir, 'manifest.json'),
        JSON.stringify({ ...listed, source: 'changed' }),
      );
      await expect(restoreDemoBackup(backupId, id)).rejects.toThrow(
        'RECOVERY_MANIFEST_INTEGRITY',
      );
    } finally {
      if (previousHost === undefined) delete process.env.DOCKER_HOST;
      else process.env.DOCKER_HOST = previousHost;
      expect(resolve(await realpath(dir))).toBe(resolve(dir));
      for (const name of [...files, 'manifest.json', 'manifest.sha256'])
        await unlink(join(dir, name)).catch((error) => {
          if (error.code !== 'ENOENT') throw error;
        });
      await rmdir(dir);
    }
  });
  test('keeps compatible restore, strict version and retained-token checks independently selectable', () => {
    expect(parseRecoveryArgs(['verify', id])).toEqual({
      mode: 'verify',
      backupId: id,
      compareDemo: false,
      exactCandidate: false,
      checkRevocation: false,
    });
    expect(
      parseRecoveryArgs([
        'verify',
        id,
        '--exact-candidate',
        '--compare-demo',
        '--check-revocation',
      ]),
    ).toEqual({
      mode: 'verify',
      backupId: id,
      compareDemo: true,
      exactCandidate: true,
      checkRevocation: true,
    });
    for (const flags of [
      ['--exact-candidate', '--exact-candidate'],
      ['--invalid'],
    ])
      expect(() => parseRecoveryArgs(['verify', id, ...flags])).toThrow(
        'RECOVERY_ARGUMENTS_INVALID',
      );
  });
  test('includes every retained WAL segment at a log rollover', () => {
    expect(
      recoveryWalFiles(
        '0000000100000000000000FE',
        '000000010000000100000001',
        16 * 1024 * 1024,
      ),
    ).toEqual([
      '0000000100000000000000FE',
      '0000000100000000000000FF',
      '000000010000000100000000',
      '000000010000000100000001',
    ]);
    expect(() =>
      recoveryWalFiles(
        '0000000100000000000000FE',
        '000000020000000100000001',
        16 * 1024 * 1024,
      ),
    ).toThrow('RECOVERY_TIMELINE_CHANGED');
  });
  test('accepts only a dedicated local Docker pipe or Unix socket', () => {
    expect(() =>
      assertLocalDockerEndpoint('npipe:////./pipe/dockerDesktopLinuxEngine'),
    ).not.toThrow();
    expect(() =>
      assertLocalDockerEndpoint('unix:///var/run/docker.sock'),
    ).not.toThrow();
    for (const endpoint of [
      'ssh://remote',
      'tcp://127.0.0.1:2375',
      'npipe:////host/pipe/docker_engine',
    ])
      expect(() => assertLocalDockerEndpoint(endpoint)).toThrow(
        'RECOVERY_DOCKER_REMOTE',
      );
  });
  test('derives exact fresh-volume identities and fixed private backup subdirectory', () => {
    expect(basename(recoveryBackupDirectory(id))).toBe(id);
    expect(recoveryVolumeNames(project)).toEqual({
      dbVolume: 'supabase_db_' + project,
      storageVolume: 'supabase_storage_' + project,
    });
    for (const value of [
      '..',
      'demo',
      '/tmp/backups',
      id + '/',
      id.toUpperCase(),
    ])
      expect(() => recoveryBackupDirectory(value)).toThrow(
        'RECOVERY_ID_INVALID',
      );
  });
  test('rejects aliases for the persistent demo before contacting Docker or reading an archive', async () => {
    await expect(
      restoreDemoBackup(id, 'alunza-edu-laboratorio-demo'),
    ).rejects.toThrow('RECOVERY_PROJECT_INVALID');
    await expect(
      removeRecoveryVolumes('alunza-edu-laboratorio-demo', digest),
    ).rejects.toThrow('RECOVERY_PROJECT_INVALID');
    await expect(removeRecoveryVolumes(project, '')).rejects.toThrow(
      'RECOVERY_OWNER_INVALID',
    );
    await expect(verifyRecoveryBackup('../' + id)).rejects.toThrow(
      'RECOVERY_ID_INVALID',
    );
  });
  test('requires exact checked artifacts, matching identity and pinned images', () => {
    expect(validateRecoveryManifest(manifest, id)).toBe(manifest);
    expect(() =>
      validateRecoveryManifest({ ...manifest, source: project }, id),
    ).toThrow();
    expect(() =>
      validateRecoveryManifest(
        { ...manifest, databaseImage: 'postgres:latest' },
        id,
      ),
    ).toThrow();
    expect(() =>
      validateRecoveryManifest({ ...manifest, backupId: 'eeeeeeeeeeee' }, id),
    ).toThrow();
    const missing = { ...manifest.files };
    delete missing['storage.tar.gz'];
    expect(() =>
      validateRecoveryManifest({ ...manifest, files: missing }, id),
    ).toThrow('RECOVERY_FILE_SET_INVALID');
    expect(() =>
      validateRecoveryManifest(
        { ...manifest, files: { ...manifest.files, '../../unsafe': digest } },
        id,
      ),
    ).toThrow('RECOVERY_FILE_SET_INVALID');
    expect(() =>
      validateRecoveryManifest(
        { ...manifest, files: { ...manifest.files, 'runtime.json': '0' } },
        id,
      ),
    ).toThrow();
  });
});
