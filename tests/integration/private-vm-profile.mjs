import assert from 'node:assert/strict';
import { randomBytes, randomUUID } from 'node:crypto';
import { constants } from 'node:fs';
import pg from 'pg';
import { activities } from '../../fixtures/demo/academic.mjs';
import {
  mkdir,
  copyFile,
  lstat,
  rename,
  unlink,
  readFile,
  readdir,
  realpath,
  writeFile,
} from 'node:fs/promises';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import {
  privateVmTarget,
  assertRuntimeTarget,
} from '../../scripts/local-target.mjs';
import {
  cli,
  migrate,
  portAvailable,
  redactDiagnostics,
  root,
  run,
  seed,
} from '../../scripts/local.mjs';
import { normalizeSigningKeys } from '../../scripts/local-signing-keys.mjs';
import { buildTestConfig } from '../../scripts/test-environment.mjs';

// Con Node 24.21.0, ejecutar «node tests/integration/private-vm-profile.mjs <acción>».
// new reserva un perfil vacío. resume arranca el perfil conservado o completa un
// arranque interrumpido. verify comprueba las publicaciones del perfil activo.
// stop detiene Auth/PostgreSQL y el router conservando los volúmenes e historial.
// Con Auth/PostgreSQL activos y Nest detenido, «migrate-slots <UUID-del-host>»
// instala únicamente la migración de cupos en un perfil conservado anterior.
export const profileDirectory = join(
  root,
  '.local',
  'ryzen-private-submissions',
);
export const ctx = {
  ...privateVmTarget,
  projectDir: profileDirectory,
  statePath: join(profileDirectory, 'runtime.json'),
};
const router = ctx.projectId + '-loopback';
const ownership = 'alunza.private-vm-profile=' + ctx.projectId;
const exposed = [
  [ctx.authPort, 'kong', 8000],
  [ctx.dbPort, 'db', 5432],
];
const docker = (args, opts) => run('docker', args, opts);
const safePath = async (path) =>
  assert.equal(resolve(await realpath(path)), resolve(path));
const marker = join(profileDirectory, 'initialized');
const slotsMigration = '20261129192952_practice_local_vm_host_slots.sql';
const slotsVersion = slotsMigration.split('_')[0];

function parsePrivateJson(text) {
  try {
    return JSON.parse(text);
  } catch {
    throw new Error('PROFILE_PRIVATE_JSON_INVALID');
  }
}

async function exists(path) {
  try {
    await lstat(path);
  } catch (error) {
    if (error.code === 'ENOENT') return false;
    throw error;
  }
  await safePath(path);
  return true;
}

async function replaceFile(path, content) {
  const tmp = path + '.' + randomUUID() + '.tmp';
  await writeFile(tmp, content, { flag: 'wx', mode: 0o600 });
  try {
    await rename(tmp, path);
  } finally {
    await unlink(tmp).catch((error) => {
      if (error.code !== 'ENOENT') throw error;
    });
  }
}

async function withLifecycleLock(action) {
  const { DatabaseSync } = await import('node:sqlite');
  const local = join(root, '.local');
  await mkdir(local, { recursive: true, mode: 0o700 });
  await safePath(local);
  await mkdir(profileDirectory, { recursive: true, mode: 0o700 });
  await safePath(profileDirectory);
  const path = join(profileDirectory, 'lifecycle.sqlite');
  await exists(path);
  const lock = new DatabaseSync(path);
  try {
    lock.exec('BEGIN EXCLUSIVE');
    return await action();
  } finally {
    lock.close();
  }
}

async function savePhase(phase) {
  await replaceFile(
    marker,
    JSON.stringify({ projectId: ctx.projectId, phase }),
  );
}
const routerCode = `
const net = require('node:net');
for (const [listenPort,host,destinationPort] of JSON.parse(process.env.TARGETS)) {
  net.createServer(socket => {
    const upstream = net.connect({host,port:destinationPort});
    socket.on('error',() => upstream.destroy());
    upstream.on('error',() => socket.destroy());
    socket.on('close',() => upstream.destroy());
    upstream.on('close',() => socket.destroy());
    socket.pipe(upstream).pipe(socket);
  }).listen(listenPort,'0.0.0.0');
}
`;

async function inventory() {
  const lists = await Promise.all([
    docker(['ps', '-a', '--format', '{{.Names}}']),
    docker(['volume', 'ls', '--format', '{{.Name}}']),
    docker(['network', 'ls', '--format', '{{.Name}}']),
  ]);
  const [containers, volumes, networks] = lists.map(({ stdout }) =>
    stdout
      .split(/\r?\n/)
      .filter(
        (name) =>
          name === router ||
          name.endsWith('_' + ctx.projectId) ||
          name === ctx.networkName,
      ),
  );
  return { containers, volumes, networks };
}

async function assertOwned(resources) {
  for (const name of resources.containers.filter((item) => item !== router)) {
    const label = await docker([
      'inspect',
      '--format',
      '{{index .Config.Labels "com.supabase.cli.project"}}',
      name,
    ]);
    assert.equal(label.stdout.trim(), ctx.projectId, 'PROFILE_CONTAINER_OWNER');
    const networks = await docker([
      'inspect',
      '--format',
      '{{json .NetworkSettings.Networks}}',
      name,
    ]);
    assert.deepEqual(
      Object.keys(JSON.parse(networks.stdout) ?? {}),
      [ctx.networkName],
      'PROFILE_EXTERNAL_NETWORK',
    );
  }
  for (const name of resources.volumes) {
    const label = await docker([
      'volume',
      'inspect',
      '--format',
      '{{index .Labels "com.supabase.cli.project"}}',
      name,
    ]);
    assert.equal(label.stdout.trim(), ctx.projectId, 'PROFILE_VOLUME_OWNER');
  }
  if (resources.networks.length) {
    assert.deepEqual(
      resources.networks,
      [ctx.networkName],
      'PROFILE_NETWORK_OWNER',
    );
    const result = await docker(['network', 'inspect', ctx.networkName]);
    const network = JSON.parse(result.stdout)[0];
    assert.ok(
      network.Internal &&
        network.Labels?.['alunza.private-vm-profile'] === ctx.projectId,
      'PROFILE_NETWORK_OWNER',
    );
  }
  if (resources.containers.includes(router)) {
    const result = await docker([
      'inspect',
      '--format',
      '{{index .Config.Labels "alunza.private-vm-profile"}}\n{{json .HostConfig.PortBindings}}',
      router,
    ]);
    const [label, bindings] = result.stdout.trim().split(/\r?\n/);
    assert.equal(label, ctx.projectId, 'PROFILE_ROUTER_OWNER');
    assert.deepEqual(
      JSON.parse(bindings),
      Object.fromEntries(
        exposed.map(([port]) => [
          port + '/tcp',
          [{ HostIp: '127.0.0.1', HostPort: String(port) }],
        ]),
      ),
      'PROFILE_ROUTER_BINDINGS',
    );
  }
}

async function readPhase() {
  await safePath(marker);
  const raw = await readFile(marker, 'utf8');
  if (!raw) return 'legacy';
  const record = JSON.parse(raw);
  assert.equal(record.projectId, ctx.projectId, 'PROFILE_MARKER_OWNER');
  assert.ok(
    ['initializing', 'migrated', 'ready'].includes(record.phase),
    'PROFILE_MARKER_PHASE',
  );
  return record.phase;
}

async function fixtureReady(state) {
  const db = new pg.Client({ connectionString: state.migrationUrl });
  await db.connect();
  try {
    if (
      !(await db.query("SELECT to_regclass('app.activities') AS found")).rows[0]
        .found
    )
      return false;
    const ids = activities.map((item) => item.id);
    const result = await db.query(
      'SELECT id FROM app.activities WHERE id = ANY($1::uuid[])',
      [ids],
    );
    assert.ok(
      result.rowCount === 0 || result.rowCount === ids.length,
      'PROFILE_FIXTURE_INCONSISTENT',
    );
    return result.rowCount === ids.length;
  } finally {
    await db.end();
  }
}

export async function finishDatabase(
  phase,
  state,
  ops = { fixtureReady, migrate, seed, savePhase },
) {
  if (phase === 'ready') return;
  if (
    ['legacy', 'migrated'].includes(phase) &&
    (await ops.fixtureReady(state))
  ) {
    await ops.savePhase('ready');
    return;
  }
  if (phase !== 'migrated') {
    await ops.migrate(ctx);
    await ops.savePhase('migrated');
  }
  await ops.seed(ctx);
  await ops.savePhase('ready');
}

export async function reserveNewProfile(
  resources,
  {
    fileExists = exists,
    available = portAvailable,
    mark = savePhase,
    legacyMarker = false,
  } = {},
) {
  if (!legacyMarker)
    assert.ok(!(await fileExists(marker)), 'PROFILE_EXISTS_USE_RESUME');
  assert.ok(
    !(await fileExists(ctx.statePath)) &&
      !(await fileExists(join(profileDirectory, 'supabase'))),
    'PROFILE_FILES_ALREADY_EXIST',
  );
  assert.ok(
    Object.values(resources).every((names) => names.length === 0),
    'PROFILE_RESOURCE_ALREADY_EXISTS',
  );
  for (const port of [
    ctx.authPort,
    ctx.dbPort,
    ctx.studioPort,
    ctx.mailPort,
    ctx.shadowPort,
    ctx.apiPort,
  ])
    assert.ok(await available(port), 'PROFILE_PORT_OCCUPIED');
  await mark('initializing');
  return 'initializing';
}

export function assertRetainedData(phase, previous, volumes) {
  if (previous) {
    assertRuntimeTarget(previous, privateVmTarget);
    assert.ok(
      /^[a-f0-9]{64}$/.test(previous.applicationPassword) &&
        previous.fixturePassword?.length >= 24,
      'PROFILE_RUNTIME_INCOMPLETE',
    );
    for (const name of ['db', 'storage'])
      assert.ok(
        volumes.includes(`supabase_${name}_${ctx.projectId}`),
        'PROFILE_RETAINED_VOLUME_MISSING',
      );
  } else {
    assert.ok(
      ['initializing', 'legacy'].includes(phase),
      'PROFILE_RUNTIME_MISSING',
    );
  }
}

async function startProfile(fresh) {
  const resources = await inventory();
  let phase = fresh ? await reserveNewProfile(resources) : await readPhase();
  await assertOwned(resources);
  const previous = (await exists(ctx.statePath))
    ? parsePrivateJson(await readFile(ctx.statePath, 'utf8'))
    : null;
  assertRetainedData(phase, previous, resources.volumes);
  if (
    !previous &&
    phase === 'legacy' &&
    !(await exists(join(profileDirectory, 'supabase')))
  ) {
    phase = await reserveNewProfile(resources, { legacyMarker: true });
  }
  const retained = Object.values(resources).some((names) => names.length > 0);
  await prepareConfig(Boolean(previous) || retained);
  await startServices(resources);
  const state = await runtimeState(previous, retained);
  await finishDatabase(phase, state);
  console.log('PRIVATE_VM_DB_READY');
}

async function prepareConfig(keepExisting) {
  const dbDir = join(profileDirectory, 'supabase');
  const configPath = join(dbDir, 'config.toml');
  const signing = join(dbDir, 'signing_keys.json');
  if (keepExisting) {
    await safePath(configPath);
    await safePath(signing);
    normalizeSigningKeys(parsePrivateJson(await readFile(signing, 'utf8')));
    return;
  }
  if (!(await exists(dbDir))) await mkdir(dbDir, { mode: 0o700 });
  if (!(await exists(configPath))) {
    for (const dir of ['migrations', 'templates']) {
      const destination = join(dbDir, dir);
      if (!(await exists(destination))) await mkdir(destination);
      const source = join(root, 'supabase', dir);
      for (const file of await readdir(source, { withFileTypes: true })) {
        assert.ok(file.isFile(), 'PROFILE_SOURCE_FILE_EXPECTED');
        const path = join(destination, file.name);
        const content = await readFile(join(source, file.name));
        if (!(await exists(path))) await replaceFile(path, content);
        else
          assert.ok(
            (await readFile(path)).equals(content),
            'PROFILE_SETUP_FILE_CHANGED',
          );
      }
    }
    const config = buildTestConfig(
      await readFile(join(root, 'supabase/config.toml'), 'utf8'),
      ctx,
    );
    await replaceFile(configPath, config);
  }
  if (!(await exists(signing))) await replaceFile(signing, '[]\n');
  let keys = parsePrivateJson(await readFile(signing, 'utf8'));
  if (Array.isArray(keys) && keys.length === 0) {
    await cli(ctx, ['gen', 'signing-key', '--algorithm', 'ES256', '--append']);
    keys = parsePrivateJson(await readFile(signing, 'utf8'));
  }
  const normalized = normalizeSigningKeys(keys);
  if (JSON.stringify(keys) !== JSON.stringify(normalized))
    await replaceFile(signing, JSON.stringify(normalized));
}

async function startServices(resources) {
  if (!resources.networks.includes(ctx.networkName))
    await docker([
      'network',
      'create',
      '--internal',
      '--driver',
      'bridge',
      '--label',
      ownership,
      ctx.networkName,
    ]);
  const args = [
    'create',
    '--name',
    router,
    '--label',
    ownership,
    '--network',
    'bridge',
    '--read-only',
    '--cap-drop',
    'ALL',
    '--security-opt',
    'no-new-privileges',
    '--user',
    'node',
    '--restart',
    'no',
  ];
  for (const [port] of exposed) args.push('-p', `127.0.0.1:${port}:${port}`);
  args.push(
    '-e',
    'TARGETS=' +
      JSON.stringify(
        exposed.map(([p, role, d]) => [
          p,
          'supabase_' + role + '_' + ctx.projectId,
          d,
        ]),
      ),
    '--entrypoint',
    'node',
    'node:24.21.0-bookworm-slim',
    '-e',
    routerCode,
  );
  if (!resources.containers.includes(router)) await docker(args);
  const attached = JSON.parse(
    (
      await docker([
        'inspect',
        '--format',
        '{{json .NetworkSettings.Networks}}',
        router,
      ])
    ).stdout,
  );
  if (!Object.hasOwn(attached, ctx.networkName))
    await docker(['network', 'connect', ctx.networkName, router]);
  await docker(['start', router]);
  console.log('Arrancando los servicios aislados del perfil privado.');
  await cli(ctx, ['start']);
  await verifyBindings();
}

async function runtimeState(previous, retained) {
  const { stdout } = await cli(ctx, ['status', '--output', 'json']);
  const info = parsePrivateJson(stdout);
  const observed = {
    projectId: ctx.projectId,
    authUrl: ctx.authUrl,
    publishableKey: info.PUBLISHABLE_KEY ?? info.ANON_KEY,
    authAdminKey: info.SECRET_KEY ?? info.SERVICE_ROLE_KEY,
    migrationUrl: info.DB_URL,
  };
  assertRuntimeTarget(observed, privateVmTarget);
  assert.ok(
    observed.authAdminKey && observed.publishableKey,
    'PROFILE_RUNTIME_INCOMPLETE',
  );
  if (previous) {
    // Do not print assertion diffs for keys or connection strings.
    assert.ok(
      observed.migrationUrl === previous.migrationUrl,
      'PROFILE_RUNTIME_CHANGED',
    );
    if (
      observed.authAdminKey === previous.authAdminKey &&
      observed.publishableKey === previous.publishableKey
    )
      return previous;
    const refreshed = { ...previous, ...observed };
    await replaceFile(ctx.statePath, JSON.stringify(refreshed));
    return refreshed;
  }
  if (retained) {
    // A missing runtime may only be re-created before the first fixture write.
    const db = new pg.Client({ connectionString: observed.migrationUrl });
    await db.connect();
    try {
      const auth = await db.query(
        'SELECT EXISTS (SELECT FROM auth.users) AS populated',
      );
      assert.ok(!auth.rows[0].populated, 'PROFILE_RETAINED_RUNTIME_MISSING');
      const table = await db.query(
        "SELECT to_regclass('app.organizations') AS found",
      );
      if (table.rows[0].found) {
        const organizations = await db.query(
          'SELECT EXISTS (SELECT FROM app.organizations) AS populated',
        );
        assert.ok(
          !organizations.rows[0].populated,
          'PROFILE_RETAINED_RUNTIME_MISSING',
        );
      }
    } finally {
      await db.end();
    }
  }
  const state = {
    ...observed,
    applicationPassword: randomBytes(32).toString('hex'),
    fixturePassword: randomBytes(24).toString('base64url'),
  };
  await replaceFile(ctx.statePath, JSON.stringify(state));
  return state;
}

export async function verifyBindings() {
  const network = JSON.parse(
    (await docker(['network', 'inspect', ctx.networkName])).stdout,
  )[0];
  assert.ok(
    network.Internal &&
      network.Labels?.['alunza.private-vm-profile'] === ctx.projectId,
  );
  const project = await docker([
    'ps',
    '--filter',
    'label=com.supabase.cli.project=' + ctx.projectId,
    '--format',
    '{{.Names}}',
  ]);
  const names = project.stdout.trim().split(/\r?\n/);
  assert.ok(
    names.includes('supabase_db_' + ctx.projectId) &&
      names.includes('supabase_auth_' + ctx.projectId),
  );
  for (const name of names) {
    const ports = JSON.parse(
      (
        await docker([
          'inspect',
          '--format',
          '{{json .NetworkSettings.Ports}}',
          name,
        ])
      ).stdout,
    );
    assert.ok(
      Object.values(ports ?? {}).every((bindings) => !bindings?.length),
      'PROFILE_EXTERNAL_BINDING',
    );
  }
  const ports = JSON.parse(
    (
      await docker([
        'inspect',
        '--format',
        '{{json .NetworkSettings.Ports}}',
        router,
      ])
    ).stdout,
  );
  for (const [port] of exposed)
    assert.deepEqual(ports[port + '/tcp'], [
      { HostIp: '127.0.0.1', HostPort: String(port) },
    ]);
}

async function stop() {
  await readPhase();
  const resources = await inventory();
  if (Object.values(resources).some((names) => names.length)) {
    assert.ok(
      await exists(join(profileDirectory, 'supabase', 'config.toml')),
      'PROFILE_CONFIG_MISSING',
    );
  }
  await assertOwned(resources);
  try {
    if (resources.containers.some((name) => name !== router))
      await cli(ctx, ['stop']);
  } finally {
    if (resources.containers.includes(router)) await docker(['stop', router]);
  }
  console.log('Perfil privado detenido; volúmenes e historial conservados.');
}

export function planSlotMigration(files, applied) {
  const versions = files
    .filter((name) => name.endsWith('.sql'))
    .map((name) => {
      const parsed = /^(\d{14})_[a-zA-Z0-9_]+\.sql$/.exec(name);
      assert.ok(
        parsed && (parsed[1] !== slotsVersion || name === slotsMigration),
        'PROFILE_MIGRATION_NAME',
      );
      return parsed[1];
    });
  assert.equal(
    new Set(versions).size,
    versions.length,
    'PROFILE_DUPLICATE_MIGRATION',
  );
  assert.deepEqual(
    versions.filter((v) => v !== slotsVersion).sort(),
    applied.filter((v) => v !== slotsVersion).sort(),
    'PROFILE_UNEXPECTED_MIGRATIONS',
  );
  return !applied.includes(slotsVersion);
}

async function migrateSlots(hostId) {
  assert.match(
    hostId ?? '',
    /^[a-f0-9]{8}-[a-f0-9]{4}-[1-8][a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/,
    'PROFILE_HOST_ID_REQUIRED',
  );
  const resources = await inventory();
  await assertOwned(resources);
  await verifyBindings();
  await safePath(ctx.statePath);
  const state = parsePrivateJson(await readFile(ctx.statePath, 'utf8'));
  const phase = await readPhase();
  assert.ok(['legacy', 'ready'].includes(phase), 'PROFILE_FINISH_SETUP_FIRST');
  assertRetainedData(phase, state, resources.volumes);
  const db = new pg.Client({ connectionString: state.migrationUrl });
  await db.connect();
  try {
    const guard = await db.query(
      "SELECT pg_try_advisory_lock(hashtextextended('alunza-private-campaign:' || $1::text,0)) AS acquired",
      [hostId],
    );
    assert.ok(
      guard.rows[0].acquired && (await portAvailable(ctx.apiPort)),
      'PROFILE_STOP_API_AND_CAMPAIGN',
    );
    const ledger = await db.query(
      "SELECT context->>'hostId' AS host, bool_or(cleanup_state='PENDING') AS pending FROM app_private.local_vm_resources GROUP BY 1",
    );
    assert.ok(
      ledger.rows.every((r) => r.host === hostId && !r.pending),
      'PROFILE_HOST_OR_CLEANUP_MISMATCH',
    );
    const directory = join(profileDirectory, 'supabase', 'migrations');
    await safePath(directory);
    const source = join(root, 'supabase', 'migrations', slotsMigration);
    await safePath(source);
    const versions = async () =>
      (
        await db.query(
          'SELECT version FROM supabase_migrations.schema_migrations',
        )
      ).rows.map((r) => r.version);
    const pending = planSlotMigration(
      await readdir(directory),
      await versions(),
    );
    const target = join(directory, slotsMigration);
    if (!(await exists(target)))
      await copyFile(source, target, constants.COPYFILE_EXCL);
    assert.ok(
      (await readFile(source)).equals(await readFile(target)),
      'PROFILE_SLOT_MIGRATION_CHANGED',
    );
    if (pending) await cli(ctx, ['migration', 'up', '--local']);
    assert.equal(
      planSlotMigration(await readdir(directory), await versions()),
      false,
      'PROFILE_MIGRATION_NOT_APPLIED',
    );
    const installed = await db.query(
      "SELECT to_regclass('app_private.local_vm_host_capacity') IS NOT NULL AS installed",
    );
    assert.ok(installed.rows[0].installed, 'PROFILE_MIGRATION_SCHEMA_MISSING');
    console.log('Migración de cupos instalada en el perfil privado.');
  } finally {
    await db.end();
  }
}

if (
  process.argv[1] &&
  import.meta.url === pathToFileURL(resolve(process.argv[1])).href
) {
  try {
    if (process.argv[2] === 'new' || process.argv[2] === 'resume')
      await withLifecycleLock(() => startProfile(process.argv[2] === 'new'));
    else if (process.argv[2] === 'verify') await verifyBindings();
    else if (process.argv[2] === 'stop') await withLifecycleLock(stop);
    else if (process.argv[2] === 'migrate-slots')
      await withLifecycleLock(() => migrateSlots(process.argv[3]));
    else
      throw new Error(
        'Use new, resume, verify, stop or migrate-slots <host UUID>.',
      );
  } catch (error) {
    console.error(error.message);
    const diagnostics = error.output ?? '';
    for (const code of [
      'connection refused',
      'failed to connect',
      'failed to start',
      'connection reset',
      'unhealthy',
      'timed out',
      'permission denied',
      'No such file',
      'already exists',
      'invalid config',
      'unreachable',
    ])
      if (diagnostics.toLowerCase().includes(code.toLowerCase()))
        console.error(code);
    if (diagnostics)
      await writeFile(
        join(profileDirectory, 'bootstrap-diagnostics.log'),
        redactDiagnostics(diagnostics),
        { mode: 0o600 },
      );
    process.exitCode = 1;
  }
}
