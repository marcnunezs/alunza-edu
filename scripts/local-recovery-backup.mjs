import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { createHash, randomBytes } from 'node:crypto';
import { createReadStream, createWriteStream } from 'node:fs';
import {
  mkdir,
  readFile,
  realpath,
  lstat,
  writeFile,
  unlink,
  rmdir,
} from 'node:fs/promises';
import { createInterface } from 'node:readline';
import { join, resolve } from 'node:path';
import { pipeline } from 'node:stream/promises';
import { createGunzip, createGzip } from 'node:zlib';
import { root, run } from './local.mjs';
import { readCoverageCandidate } from './quality-coverage.mjs';
import {
  localDemoTarget,
  localDemoWorkspaceDirectory,
  assertRuntimeTarget,
} from './local-target.mjs';

const source = localDemoTarget.projectId;
const backups = join(root, '.local/recovery-backups');
const demoDir = join(root, localDemoWorkspaceDirectory);
const files = [
  'base.tar.gz',
  'wal.tar.gz',
  'backup_label',
  'storage.tar.gz',
  'config.toml',
  'signing_keys.json',
  'runtime.json',
  'services.json',
  'three-role-snapshot.json',
];
const copyFiles = {
  'config.toml': join(demoDir, 'supabase/config.toml'),
  'signing_keys.json': join(demoDir, 'supabase/signing_keys.json'),
  'runtime.json': join(demoDir, '.local/runtime.json'),
  'three-role-snapshot.json': join(
    root,
    '.local/evidence/local-demo/three-role-snapshot.json',
  ),
};
const imagePattern = /^sha256:[a-f0-9]{64}$/;
const digestPattern = /^[a-f0-9]{64}$/;
const projectPattern = /^alunza-recovery-[a-f0-9]{12}$/;
const ownerPattern = /^[a-f0-9]{32}$/;
const ownerLabel = 'com.alunza.recovery.owner';
const projectLabel = 'com.alunza.recovery.project';
const storageArchive = (preserveMtime) => `set -eu
set -- /nix/store/*-gnutar-*/bin/tar
test "$#" -eq 1 && test -x "$1"
exec "$1" --sort=name --format=pax ${preserveMtime ? '' : '--mtime=@0'} --numeric-owner --xattrs --xattrs-include='*' --acls --pax-option=delete=atime,delete=ctime,exthdr.name=%d/PaxHeaders/%f -cf - -C /storage .`;

export function recoveryBackupDirectory(id) {
  assert.match(id, /^[a-f0-9]{12}$/, 'RECOVERY_ID_INVALID');
  return join(backups, id);
}

export function recoveryVolumeNames(projectId) {
  assert.match(projectId, projectPattern, 'RECOVERY_PROJECT_INVALID');
  return {
    dbVolume: `supabase_db_${projectId}`,
    storageVolume: `supabase_storage_${projectId}`,
  };
}

async function noLinks(path) {
  assert.equal(
    resolve(await realpath(path)),
    resolve(path),
    'RECOVERY_PATH_REDIRECTED',
  );
  return path;
}

async function privateFile(path, data) {
  await writeFile(path, data, { flag: 'wx', mode: 0o600 });
}

async function reserveDirectory(id) {
  const directory = recoveryBackupDirectory(id);
  await noLinks(join(root, '.local'));
  await mkdir(backups, { mode: 0o700, recursive: true });
  await noLinks(backups);
  await mkdir(directory, { mode: 0o700 });
  if (process.platform === 'win32') {
    const { stdout } = await run('whoami', ['/user', '/fo', 'csv', '/nh']);
    const sid = stdout.match(/"(S-\d+(?:-\d+)+)"\s*$/i)?.[1];
    assert.ok(sid, 'RECOVERY_ACL_USER_UNKNOWN');
    await run('icacls', [
      directory,
      '/inheritance:r',
      '/grant:r',
      `*${sid}:(OI)(CI)F`,
      '*S-1-5-18:(OI)(CI)F',
      '*S-1-5-32-544:(OI)(CI)F',
    ]);
  }
  return directory;
}

export function assertLocalDockerEndpoint(endpoint) {
  assert.match(
    endpoint,
    /^(?:npipe:\/\/\/\/\.\/pipe\/[\w.-]+|unix:\/\/\/[\w./-]+\.sock)$/,
    'RECOVERY_DOCKER_REMOTE',
  );
}

async function dockerClient() {
  assert.ok(!process.env.DOCKER_HOST, 'RECOVERY_DOCKER_HOST_OVERRIDE');
  const context = (await run('docker', ['context', 'show'])).stdout.trim();
  const endpoint = (
    await run('docker', [
      'context',
      'inspect',
      context,
      '--format',
      '{{.Endpoints.docker.Host}}',
    ])
  ).stdout.trim();
  assertLocalDockerEndpoint(endpoint);
  // Pin the validated endpoint for every call, even if the active context changes.
  return ['--host', endpoint];
}

async function docker(client, args) {
  return (await run('docker', [...client, ...args])).stdout.trim();
}

async function checkedContainer(client, project, service) {
  assert.ok(
    project === source || projectPattern.test(project),
    'RECOVERY_PROJECT_INVALID',
  );
  const name = `supabase_${service}_${project}`;
  const format =
    '{"name":{{json .Name}},"image":{{json .Image}},"running":{{.State.Running}},"mounts":{{json .Mounts}},"labels":{{json .Config.Labels}}}';
  const meta = JSON.parse(
    await docker(client, [
      'inspect',
      '--type',
      'container',
      '--format',
      format,
      name,
    ]),
  );
  assert.equal(meta.name, '/' + name);
  assert.equal(
    meta.labels?.[
      project === source ? 'com.supabase.cli.project' : projectLabel
    ],
    project,
    'RECOVERY_CONTAINER_PROJECT_MISMATCH',
  );
  assert.equal(meta.running, true, 'RECOVERY_SERVICE_STOPPED');
  assert.match(meta.image, imagePattern);
  const mount = meta.mounts.find(
    (m) =>
      m.Destination ===
      (service === 'db' ? '/var/lib/postgresql/data' : '/mnt'),
  );
  assert.ok(
    mount?.Type === 'volume' && mount.Name === name && mount.Driver === 'local',
    'RECOVERY_WRONG_DATA_VOLUME',
  );
  return { image: meta.image, name };
}

async function sha256(path) {
  await noLinks(path);
  assert.ok((await lstat(path)).isFile(), 'RECOVERY_FILE_INVALID');
  const hash = createHash('sha256');
  for await (const part of createReadStream(path)) hash.update(part);
  return hash.digest('hex');
}

// No PTY or UTF-8 conversion is allowed on the PostgreSQL/Storage byte streams.
async function captureArchive(client, args, destination) {
  const child = spawn('docker', [...client, ...args], {
    windowsHide: true,
    stdio: ['ignore', 'pipe', 'ignore'],
  });
  const finished = new Promise((ok, fail) => {
    child.once('error', fail);
    child.once('close', (code) =>
      code === 0 ? ok() : fail(new Error('RECOVERY_ARCHIVE_DOCKER_FAILED')),
    );
  });
  const digest = createHash('sha256');
  try {
    const gzip = createGzip();
    const output = destination
      ? createWriteStream(destination, { flags: 'wx', mode: 0o600 })
      : digest;
    await Promise.all([
      finished,
      destination
        ? pipeline(child.stdout, gzip, output)
        : pipeline(child.stdout, output),
    ]);
    return destination ? undefined : digest.digest('hex');
  } finally {
    if (child.exitCode === null) child.kill();
  }
}

function storageReadArgs(dbImage, volume, preserveMtime = false) {
  return [
    'run',
    '--rm',
    '--pull=never',
    '--network',
    'none',
    '--read-only',
    '--mount',
    `type=volume,source=${volume},target=/storage,readonly`,
    '--entrypoint',
    'sh',
    dbImage,
    '-ec',
    storageArchive(preserveMtime),
  ];
}

const sqlArgs = [
  'sh',
  '-ec',
  'export PGPASSWORD="$POSTGRES_PASSWORD"; exec psql -X -qAtw -v ON_ERROR_STOP=1 -U supabase_admin -d postgres "$@"',
  'psql',
];
const schemaFilter = `(n.nspname IN ('app','app_private','storage') OR
  (n.nspname='auth' AND c.relname IN ('users','identities'))) AND c.relkind='r'`;

async function readFingerprint(client, project) {
  const db = await checkedContainer(client, project, 'db');
  const storage = await checkedContainer(client, project, 'storage');
  const selectTables = `SELECT json_agg(json_build_array(n.nspname,c.relname) ORDER BY n.nspname,c.relname)
    FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace WHERE ${schemaFilter}`;
  const names = JSON.parse(
    await docker(client, ['exec', db.name, ...sqlArgs, '-c', selectTables]),
  );
  assert.ok(
    names.some(([n, t]) => n === 'auth' && t === 'users') &&
      names.some(([n, t]) => n === 'storage' && t === 'objects'),
    'RECOVERY_DATABASE_INCOMPLETE',
  );
  const queries = names.map(([schema, table]) => {
    assert.match(schema, /^[a-z_][a-z0-9_]*$/);
    assert.match(table, /^[a-z_][a-z0-9_]*$/);
    // Sign-in refresh timestamps and Auth sessions are volatile. Every account,
    // identity, credential verifier and membership is still covered.
    const row =
      schema === 'auth'
        ? "to_jsonb(t)-'last_sign_in_at'-'updated_at'"
        : 'to_jsonb(t)';
    return `SELECT json_build_array('${schema}.${table}', count(*), encode(sha256(convert_to(coalesce(string_agg(h,'' ORDER BY h),''),'UTF8')),'hex'))
      FROM (SELECT encode(sha256(convert_to((${row})::text,'UTF8')),'hex') h FROM "${schema}"."${table}" t) x`;
  });
  const sql =
    'BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY;\n' +
    queries.join(';\n') +
    ';\nCOMMIT;';
  const output = await docker(client, ['exec', db.name, ...sqlArgs, '-c', sql]);
  const tables = output.split(/\r?\n/).map((line) => JSON.parse(line));
  assert.equal(tables.length, names.length);
  const storageSha256 = await captureArchive(
    client,
    storageReadArgs(db.image, storage.name),
  );
  return { tables, storageSha256 };
}

export async function demoFingerprint(projectId = source) {
  assert.ok(
    projectId === source || projectPattern.test(projectId),
    'RECOVERY_PROJECT_INVALID',
  );
  return readFingerprint(await dockerClient(), projectId);
}

// Compare installed migration versions, policies and table privileges before
// NestJS starts. Only counts, version numbers and hashes leave PostgreSQL.
export async function readRecoveryCatalog(projectId) {
  const client = await dockerClient();
  const db = await checkedContainer(client, projectId, 'db');
  const sql = `BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY;
    WITH policies AS (
      SELECT to_jsonb(p)::text AS item FROM pg_policies p
      WHERE schemaname IN ('app','app_private','storage')
    ), relations AS (
      SELECT jsonb_build_array(n.nspname,c.relname,c.relrowsecurity,
        c.relforcerowsecurity,pg_get_userbyid(c.relowner),c.relacl::text)::text AS item
      FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace
      WHERE n.nspname IN ('app','app_private','storage') AND c.relkind IN ('r','p','v','m','S')
    ) SELECT json_build_object(
      'migrations',(SELECT coalesce(json_agg(version ORDER BY version),'[]'::json) FROM supabase_migrations.schema_migrations),
      'policyCount',(SELECT count(*) FROM policies),
      'policiesSha256',(SELECT encode(sha256(convert_to(coalesce(string_agg(item,E'\\n' ORDER BY item),''),'UTF8')),'hex') FROM policies),
      'relationCount',(SELECT count(*) FROM relations),
      'relationPermissionsSha256',(SELECT encode(sha256(convert_to(coalesce(string_agg(item,E'\\n' ORDER BY item),''),'UTF8')),'hex') FROM relations));
    COMMIT;`;
  return JSON.parse(
    await docker(client, ['exec', db.name, ...sqlArgs, '-c', sql]),
  );
}

export function recoveryWalFiles(first, last, segmentBytes) {
  for (const name of [first, last]) assert.match(name, /^[A-F0-9]{24}$/);
  assert.equal(
    first.slice(0, 8),
    last.slice(0, 8),
    'RECOVERY_TIMELINE_CHANGED',
  );
  const perLog = 2 ** 32 / segmentBytes;
  assert.ok(
    Number.isSafeInteger(perLog) && segmentBytes >= 2 ** 20,
    'RECOVERY_WAL_SEGMENT_SIZE',
  );
  const index = (file) =>
    parseInt(file.slice(8, 16), 16) * perLog + parseInt(file.slice(16), 16);
  const end = index(last);
  const start = index(first);
  assert.ok(Number.isSafeInteger(end) && end >= start, 'RECOVERY_WAL_RANGE');
  const hex = (n) => n.toString(16).toUpperCase().padStart(8, '0');
  const names = [];
  for (let i = start; i <= end; i++)
    names.push(
      first.slice(0, 8) + hex(Math.floor(i / perLog)) + hex(i % perLog),
    );
  return names;
}

// The CLI does not grant physical replication connections in its HBA. The
// supported low-level SQL backup API keeps the same PostgreSQL session open
// while files are copied. A temporary slot retains every required WAL segment
// until the copied interval is complete, including when archive_mode is off.
async function physicalBackup(client, db, directory, id) {
  const proc = spawn('docker', [...client, 'exec', '-i', db.name, ...sqlArgs], {
    stdio: ['pipe', 'pipe', 'ignore'],
    windowsHide: true,
  });
  const finished = new Promise((ok, fail) => {
    proc.once('close', ok);
    proc.once('error', fail);
  });
  const lines = createInterface({ input: proc.stdout, crlfDelay: Infinity })[
    Symbol.asyncIterator
  ]();
  const query = async (sql) => {
    proc.stdin.write(sql + ';\n');
    const { value, done } = await lines.next();
    assert.ok(!done, 'RECOVERY_BACKUP_SQL_FAILED');
    return JSON.parse(value);
  };
  const tarArgs = [
    'run',
    '--rm',
    '--pull=never',
    '--read-only',
    '--network',
    'none',
    '--mount',
    `type=volume,source=${db.name},target=/cluster,readonly`,
    '--entrypoint',
    'sh',
    db.image,
    '-ec',
  ];
  try {
    const preflight = await query(
      "SELECT json_build_array(pg_is_in_recovery(),(SELECT count(*) FROM pg_tablespace WHERE pg_tablespace_location(oid)<>''),pg_size_bytes(current_setting('wal_segment_size')))",
    );
    assert.ok(!preflight[0] && preflight[1] === 0, 'RECOVERY_CLUSTER_LAYOUT');
    const slot = 'alunza_recovery_' + id;
    assert.equal(
      await query(
        `SELECT to_json(slot_name) FROM pg_create_physical_replication_slot('${slot}',true,true)`,
      ),
      slot,
    );
    const begin = await query(
      `SELECT json_build_array(lsn,pg_walfile_name(lsn+1)) FROM pg_backup_start('alunza_${id}',true) lsn`,
    );
    const exclude = [
      'postmaster.pid',
      'postmaster.opts',
      'backup_label',
      'tablespace_map',
      'pg_wal/*',
      'pg_stat_tmp/*',
      'pg_dynshmem/*',
      'pg_notify/*',
      'pg_serial/*',
      'pg_snapshots/*',
      'pg_subtrans/*',
      'pg_replslot/*',
      'pg_logical/snapshots/*',
      'pg_logical/mappings/*',
    ];
    // Fail closed on unreadable, disappearing or changing files. Never suppress
    // a tar failure. Only ephemeral contents allowed by the PG backup protocol
    // are omitted. External tablespaces/symlinks require another backup method.
    await captureArchive(
      client,
      [
        ...tarArgs,
        `set -eu
      test -z "$(find /cluster -type l -print -quit)"
      set -- /nix/store/*-gnutar-*/bin/tar
      test "$#" -eq 1
      exec "$1" -cf - -C /cluster ${exclude.map((v) => "--exclude='./" + v + "'").join(' ')} .`,
      ],
      join(directory, 'base.tar.gz'),
    );
    const stop = await query(
      'SELECT json_build_array(lsn,pg_walfile_name(lsn),labelfile,spcmapfile) FROM pg_backup_stop(false)',
    );
    assert.equal(stop[3], '', 'RECOVERY_TABLESPACE_MAP_UNSUPPORTED');
    assert.ok(
      stop[2].startsWith('START WAL LOCATION:'),
      'RECOVERY_BACKUP_LABEL_MISSING',
    );
    const names = recoveryWalFiles(begin[1], stop[1], preflight[2]);
    await captureArchive(
      client,
      [
        ...tarArgs,
        'exec tar -cf - -C /cluster "$@"',
        'tar',
        ...names.map((name) => 'pg_wal/' + name),
      ],
      join(directory, 'wal.tar.gz'),
    );
    await privateFile(join(directory, 'backup_label'), stop[2]);
    return {
      startLsn: begin[0],
      endLsn: stop[0],
      segments: names.length,
      timeline: parseInt(names[0].slice(0, 8), 16),
    };
  } finally {
    proc.stdin.end();
    await finished;
  }
}

export async function createDemoBackup(backupId) {
  const directory = await reserveDirectory(backupId);
  try {
    return await createReservedBackup(backupId, directory);
  } catch (error) {
    assert.equal(await noLinks(directory), recoveryBackupDirectory(backupId));
    for (const name of [...files, 'manifest.json', 'manifest.sha256']) {
      await unlink(join(directory, name)).catch((cause) => {
        if (cause.code !== 'ENOENT') throw cause;
      });
    }
    await rmdir(directory);
    throw error;
  }
}

async function createReservedBackup(backupId, directory) {
  const client = await dockerClient();
  const db = await checkedContainer(client, source, 'db');
  const storage = await checkedContainer(client, source, 'storage');
  const fingerprint = await readFingerprint(client, source);
  const catalog = await readRecoveryCatalog(source);
  const storageArgs = storageReadArgs(db.image, storage.name, true);
  const storageWithTimesSha256 = await captureArchive(client, storageArgs);
  const candidate = await readCoverageCandidate(root);
  for (const [name, path] of Object.entries(copyFiles)) {
    const bytes = await readFile(await noLinks(path));
    if (name === 'runtime.json')
      assertRuntimeTarget(JSON.parse(bytes), localDemoTarget);
    if (name === 'three-role-snapshot.json')
      assert.equal(JSON.parse(bytes).projectId, source);
    await privateFile(join(directory, name), bytes);
  }
  const { captureRecoveryServices } =
    await import('./local-recovery-runtime.mjs');
  await privateFile(
    join(directory, 'services.json'),
    JSON.stringify(await captureRecoveryServices()),
  );
  const wal = await physicalBackup(client, db, directory, backupId);
  await captureArchive(client, storageArgs, join(directory, 'storage.tar.gz'));
  const archiveHash = createHash('sha256');
  await pipeline(
    createReadStream(join(directory, 'storage.tar.gz')),
    createGunzip(),
    archiveHash,
  );
  assert.equal(
    archiveHash.digest('hex'),
    storageWithTimesSha256,
    'RECOVERY_ARCHIVED_STORAGE_CHANGED',
  );
  assert.deepEqual(
    await readFingerprint(client, source),
    fingerprint,
    'RECOVERY_SOURCE_CHANGED_DURING_BACKUP',
  );
  assert.deepEqual(
    await readRecoveryCatalog(source),
    catalog,
    'RECOVERY_CATALOG_CHANGED_DURING_BACKUP',
  );
  assert.equal(
    await captureArchive(client, storageArgs),
    storageWithTimesSha256,
    'RECOVERY_STORAGE_TIMES_CHANGED',
  );
  for (const [name, path] of Object.entries(copyFiles))
    assert.equal(
      await sha256(path),
      await sha256(join(directory, name)),
      'RECOVERY_PRIVATE_INPUT_CHANGED',
    );
  const hashes = {};
  for (const file of files) hashes[file] = await sha256(join(directory, file));
  assert.deepEqual(
    await readCoverageCandidate(root),
    candidate,
    'RECOVERY_SOURCES_CHANGED',
  );
  const manifest = {
    version: 1,
    backupId,
    source,
    ...candidate,
    wal,
    storageWithTimesSha256,
    databaseImage: db.image,
    storageImage: storage.image,
    createdAt: new Date().toISOString(),
    fingerprint,
    catalog,
    files: hashes,
  };
  await privateFile(
    join(directory, 'manifest.json'),
    JSON.stringify(manifest, null, 2) + '\n',
  );
  await privateFile(
    join(directory, 'manifest.sha256'),
    (await sha256(join(directory, 'manifest.json'))) + '\n',
  );
  return manifest;
}

export function validateRecoveryManifest(manifest, backupId) {
  recoveryBackupDirectory(backupId);
  assert.equal(manifest.version, 1);
  assert.equal(manifest.backupId, backupId);
  assert.equal(manifest.source, source);
  assert.match(manifest.databaseImage, imagePattern);
  assert.match(manifest.storageImage, imagePattern);
  assert.match(manifest.commit, /^[a-f0-9]{40,64}$/);
  assert.match(manifest.sourceDigest, digestPattern);
  if (manifest.storageWithTimesSha256 !== undefined)
    assert.match(manifest.storageWithTimesSha256, digestPattern);
  if (manifest.wal.timeline !== undefined)
    assert.ok(
      Number.isSafeInteger(manifest.wal.timeline) &&
        manifest.wal.timeline > 0 &&
        manifest.wal.timeline <= 0xffffffff,
      'RECOVERY_WAL_TIMELINE_INVALID',
    );
  assert.match(manifest.wal.startLsn, /^[0-9A-F]{1,8}\/[0-9A-F]{1,8}$/);
  assert.match(manifest.wal.endLsn, /^[0-9A-F]{1,8}\/[0-9A-F]{1,8}$/);
  assert.deepEqual(
    Object.keys(manifest.files).sort(),
    [...files].sort(),
    'RECOVERY_FILE_SET_INVALID',
  );
  for (const file of files) assert.match(manifest.files[file], digestPattern);
  return manifest;
}

export async function verifyRecoveryBackup(backupId) {
  const dir = recoveryBackupDirectory(backupId);
  const recorded = (
    await readFile(await noLinks(join(dir, 'manifest.sha256')), 'utf8')
  ).trim();
  assert.equal(
    await sha256(join(dir, 'manifest.json')),
    recorded,
    'RECOVERY_MANIFEST_INTEGRITY',
  );
  const manifest = validateRecoveryManifest(
    JSON.parse(await readFile(join(dir, 'manifest.json'), 'utf8')),
    backupId,
  );
  for (const file of files)
    assert.equal(
      await sha256(join(dir, file)),
      manifest.files[file],
      'RECOVERY_BACKUP_INTEGRITY_' + file,
    );
  return manifest;
}

async function assertVolumeOwner(client, volume, projectId, owner) {
  const labels = JSON.parse(
    await docker(client, [
      'volume',
      'inspect',
      volume,
      '--format',
      '{{json .Labels}}',
    ]),
  );
  assert.equal(labels?.[ownerLabel], owner, 'RECOVERY_VOLUME_NOT_OWNED');
  assert.equal(labels?.[projectLabel], projectId, 'RECOVERY_VOLUME_NOT_OWNED');
}

export async function removeRecoveryVolumes(projectId, owner) {
  const volumes = Object.values(recoveryVolumeNames(projectId));
  assert.match(owner, ownerPattern, 'RECOVERY_OWNER_INVALID');
  const client = await dockerClient();
  const current = new Set(
    (await docker(client, ['volume', 'ls', '--format', '{{.Name}}'])).split(
      /\r?\n/,
    ),
  );
  for (const volume of volumes.filter((v) => current.has(v))) {
    await assertVolumeOwner(client, volume, projectId, owner);
    assert.equal(
      await docker(client, ['ps', '-aq', '--filter', 'volume=' + volume]),
      '',
      'RECOVERY_VOLUME_BUSY',
    );
  }
  for (const volume of volumes.filter((v) => current.has(v)))
    await docker(client, ['volume', 'rm', volume]);
}

export async function restoreDemoBackup(backupId, runId) {
  const projectId = 'alunza-recovery-' + runId;
  const volumeNames = recoveryVolumeNames(projectId);
  const manifest = await verifyRecoveryBackup(backupId);
  const client = await dockerClient();
  const current = new Set(
    (await docker(client, ['volume', 'ls', '--format', '{{.Name}}'])).split(
      /\r?\n/,
    ),
  );
  for (const volume of Object.values(volumeNames))
    assert.ok(!current.has(volume), 'RECOVERY_VOLUME_EXISTS');
  const owner = randomBytes(16).toString('hex');
  const created = [];
  try {
    for (const volume of Object.values(volumeNames)) {
      await docker(client, [
        'volume',
        'create',
        '--label',
        projectLabel + '=' + projectId,
        '--label',
        ownerLabel + '=' + owner,
        '--label',
        'com.supabase.cli.project=' + projectId,
        volume,
      ]);
      await assertVolumeOwner(client, volume, projectId, owner);
      created.push(volume);
    }
    const dir = recoveryBackupDirectory(backupId);
    assert.ok(!dir.includes(','), 'RECOVERY_DOCKER_MOUNT_PATH');
    for (const [name, volume] of Object.entries(volumeNames)) {
      const unpack =
        name === 'dbVolume'
          ? `tar -xzf /backup/base.tar.gz -C /target; tar -xzf /backup/wal.tar.gz -C /target; cp /backup/backup_label /target/backup_label; pg_waldump -q -p /target/pg_wal -t ${manifest.wal.timeline ?? 1} -s ${manifest.wal.startLsn} -e ${manifest.wal.endLsn}; chown -R postgres:postgres /target; chmod 0700 /target`
          : `set -- /nix/store/*-gnutar-*/bin/tar; test "$#" -eq 1; "$1" --numeric-owner --xattrs --xattrs-include='*' --acls -xzf /backup/storage.tar.gz -C /target`;
      await assertVolumeOwner(client, volume, projectId, owner);
      await docker(client, [
        'run',
        '--rm',
        '--pull=never',
        '--network',
        'none',
        '--read-only',
        '--mount',
        `type=bind,source=${dir},target=/backup,readonly`,
        '--mount',
        `type=volume,source=${volume},target=/target,volume-nocopy`,
        '--entrypoint',
        'sh',
        manifest.databaseImage,
        '-ec',
        'test -z "$(ls -A /target)"; ' + unpack,
      ]);
    }
    if (manifest.storageWithTimesSha256)
      assert.equal(
        await captureArchive(
          client,
          storageReadArgs(
            manifest.databaseImage,
            volumeNames.storageVolume,
            true,
          ),
        ),
        manifest.storageWithTimesSha256,
        'RECOVERY_RESTORED_STORAGE_METADATA',
      );
    return { projectId, ...volumeNames, owner };
  } catch (error) {
    // Only names created and subsequently confirmed with this nonce are ours.
    for (const volume of created) {
      await assertVolumeOwner(client, volume, projectId, owner);
      await docker(client, ['volume', 'rm', volume]);
    }
    throw error;
  }
}
