import { createHash, randomUUID } from 'node:crypto';
import {
  cp,
  lstat,
  mkdir,
  open,
  readFile,
  readdir,
  realpath,
  unlink,
  writeFile,
} from 'node:fs/promises';
import { dirname, isAbsolute, join, relative, resolve, sep } from 'node:path';
import { pathToFileURL } from 'node:url';
import { setTimeout as delay } from 'node:timers/promises';
import {
  root,
  context,
  up,
  down,
  migrate,
  seed,
  readState,
  run,
  portAvailable,
  apiEnvironment,
  redactDiagnostics,
} from './local.mjs';
import {
  developmentTarget,
  testTarget,
  physicalTestTarget,
  localDemoTarget,
  localVerificationTarget,
  localReproductionTarget,
  localDemoWorkspaceDirectory,
  localVerificationWorkspaceDirectory,
  localReproductionWorkspaceDirectory,
  assertLocalTarget,
  assertRuntimeTarget,
  targetFor,
} from './local-target.mjs';
import { buildApi, nodeService, testApi } from './test-environment.mjs';
import { startupPhaseTimings } from './lab-observability.mjs';

export const localDemoContext = context(
  join(root, localDemoWorkspaceDirectory),
  'local-demo',
);
export const localVerificationContext = context(
  join(root, localVerificationWorkspaceDirectory),
  'local-verification',
);
export const localReproductionContext = context(
  join(root, localReproductionWorkspaceDirectory),
  'local-reproduction',
);
export const localRuntimeLock = join(root, '.local/local-runtime.lock');

export function localWorkspaceContext(profile = 'demo') {
  if (profile === 'demo') return localDemoContext;
  if (profile === 'verification') return localVerificationContext;
  if (profile === 'reproduction') return localReproductionContext;
  throw new Error(
    'LOCAL_PROFILE_INVALID: use demo, verification o reproduction.',
  );
}

function checkContext(ctx) {
  assertLocalTarget(ctx);
  if (
    ![
      localDemoContext,
      localVerificationContext,
      localReproductionContext,
    ].some(
      (expected) =>
        expected.projectId === ctx.projectId &&
        resolve(expected.projectDir) === resolve(ctx.projectDir),
    )
  )
    throw new Error('LOCAL_WORKSPACE_INVALID');
}

export function buildLocalWorkspaceConfig(source, ctx) {
  checkContext(ctx);
  if (!source.includes(`project_id = "${developmentTarget.projectId}"`))
    throw new Error('LOCAL_CONFIG_SOURCE_INVALID');
  let result = source.replace(
    `project_id = "${developmentTarget.projectId}"`,
    `project_id = "${ctx.projectId}"`,
  );
  for (const key of [
    'authPort',
    'dbPort',
    'shadowPort',
    'studioPort',
    'mailPort',
    'webPort',
  ])
    result = result.replaceAll(
      new RegExp(`\\b${developmentTarget[key]}\\b`, 'g'),
      String(ctx[key]),
    );
  return result;
}

export function localWebEnvironment(ctx, state) {
  checkContext(ctx);
  assertRuntimeTarget(state, targetFor(ctx));
  return {
    ...(ctx.localVerification ? { ALUNZA_E2E_BUILD: '1' } : {}),
    [ctx.localVerification
      ? 'ALUNZA_LOCAL_VERIFICATION_BUILD'
      : 'ALUNZA_LOCAL_DEMO_BUILD']: '1',
    NEXT_PUBLIC_API_BASE_URL: ctx.apiUrl,
    NEXT_PUBLIC_SUPABASE_URL: ctx.authUrl,
    NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY: state.publishableKey,
    NEXT_TELEMETRY_DISABLED: '1',
  };
}

// Every writable path is fixed below the current checkout; never follow links
// into a historical workspace or another project, including an intermediate link.
async function ownPath(path, { directory = false } = {}) {
  const base = join(root, '.local');
  const suffix = relative(base, resolve(path));
  if (
    isAbsolute(suffix) ||
    suffix.startsWith(`..${sep}`) ||
    suffix === '..' ||
    resolve(path) === root
  )
    throw new Error('LOCAL_PATH_OUTSIDE_WORKSPACE');
  const parts = [base];
  for (const item of suffix.split(sep).filter(Boolean))
    parts.push(join(parts.at(-1), item));
  for (const item of parts) {
    try {
      const stat = await lstat(item);
      if (
        stat.isSymbolicLink() ||
        resolve(await realpath(item)) !== resolve(item)
      )
        throw new Error('LOCAL_PATH_LINK');
    } catch (error) {
      if (error.code !== 'ENOENT') throw error;
    }
  }
  if (directory) await mkdir(path, { recursive: true, mode: 0o700 });
}

async function json(path, value) {
  await ownPath(dirname(path), { directory: true });
  await ownPath(path);
  await writeFile(path, `${JSON.stringify(value, null, 2)}\n`, { mode: 0o600 });
}

async function readJson(path) {
  await ownPath(path);
  try {
    return JSON.parse(await readFile(path, 'utf8'));
  } catch (error) {
    if (error.code === 'ENOENT') return null;
    if (error instanceof SyntaxError)
      throw new Error('LOCAL_STATE_INVALID', { cause: error });
    throw error;
  }
}

async function existsInWorkspace(path) {
  await ownPath(path);
  try {
    await lstat(path);
    return true;
  } catch (error) {
    if (error.code === 'ENOENT') return false;
    throw error;
  }
}

async function hasDemoRuntime(ctx) {
  try {
    await ownPath(ctx.statePath);
    if (!(await lstat(ctx.statePath)).isFile()) throw new Error();
    const state = await readState(ctx);
    if (
      !/^[0-9a-f]{64}$/.test(state.applicationPassword ?? '') ||
      typeof state.fixturePassword !== 'string' ||
      !state.fixturePassword.length
    )
      throw new Error();
    return true;
  } catch (error) {
    if (error.code === 'ENOENT') return false;
    // JSON parsing diagnostics can contain parts of the private runtime file.
  }
  throw new Error(
    'LOCAL_DEMO_RUNTIME_INVALID: revise el estado privado de DEMO.',
  );
}

async function assertBuildCheckout(ctx, dependencies = {}) {
  if (ctx.localVerification) return;
  const exists = dependencies.exists ?? existsInWorkspace;
  const other = ctx.localDemo ? localReproductionContext : localDemoContext;
  if (await exists(join(other.projectDir, 'supabase/config.toml')))
    throw new Error(
      'LOCAL_DEMO_BUILD_SHARED: use otra copia para reproduction.',
    );
  const owned = ctx.localDemo
    ? await (dependencies.hasDemoRuntime ?? hasDemoRuntime)(ctx)
    : await exists(join(ctx.projectDir, 'supabase/config.toml'));
  if (owned) return;

  // Supabase persists data beyond the checkout's lifetime. A fresh copy must
  // not bootstrap new credentials against someone else's retained volumes.
  const command = dependencies.run ?? run;
  const volumes = await command('docker', [
    'volume',
    'ls',
    '--format',
    '{{.Name}}',
  ]);
  const retained = new Set(volumes.stdout.trim().split(/\r?\n/));
  const hasVolume = ['db', 'storage'].some((role) =>
    retained.has(`supabase_${role}_${ctx.projectId}`),
  );
  if (ctx.localDemo) {
    const message =
      'LOCAL_DEMO_RUNTIME_REQUIRED: use la copia propietaria de DEMO.';
    if (hasVolume) throw new Error(message);
    const containers = await command('docker', [
      'ps',
      '-a',
      '--format',
      '{{.Names}}',
    ]);
    if (
      containers.stdout
        .trim()
        .split(/\r?\n/)
        .includes(`supabase_db_${ctx.projectId}`)
    )
      throw new Error(message);
  } else if (hasVolume)
    throw new Error(
      'LOCAL_REPRODUCTION_VOLUMES_EXIST: use la copia propietaria.',
    );
}

function privatePath(ctx, name) {
  return join(ctx.projectDir, '.local', name);
}

async function reserve(ctx, purpose) {
  await ownPath(join(root, '.local'), { directory: true });
  const owner = {
    ownerId: randomUUID(),
    pid: process.pid,
    projectId: ctx.projectId,
    purpose,
    createdAt: new Date().toISOString(),
  };
  let file;
  try {
    file = await open(localRuntimeLock, 'wx', 0o600);
  } catch (error) {
    if (error.code === 'EEXIST')
      throw new Error(
        'LOCAL_RUNTIME_BUSY: otra sesión posee el entorno; consulte local:status.',
        { cause: error },
      );
    throw error;
  }
  await file.writeFile(JSON.stringify(owner));
  return {
    owner,
    async release() {
      const recorded = await readJson(localRuntimeLock);
      if (recorded?.ownerId !== owner.ownerId)
        throw new Error('LOCAL_LOCK_OWNER_CHANGED');
      await file.close();
      await unlink(localRuntimeLock);
    },
  };
}

export async function assertWorkspaceExclusive(ctx, dependencies = {}) {
  checkContext(ctx);
  const available = dependencies.portAvailable ?? portAvailable;
  const command = dependencies.run ?? run;
  for (const port of [ctx.apiPort, ctx.webPort])
    if (!(await available(port)))
      throw new Error(`LOCAL_PORT_OCCUPIED_${port}`);
  await assertBuildCheckout(ctx, dependencies);
  const containers = await command('docker', ['ps', '--format', '{{.Names}}']);
  const names = containers.stdout.split(/\r?\n/).filter(Boolean);
  const peers = [
    testTarget,
    physicalTestTarget,
    localDemoTarget,
    localVerificationTarget,
    localReproductionTarget,
  ].filter(
    (target) =>
      target.projectId !== ctx.projectId && target.dbPort === ctx.dbPort,
  );
  if (
    peers.some((target) =>
      names.some((name) => name.endsWith(`_${target.projectId}`)),
    )
  )
    throw new Error(
      'LOCAL_PEER_RUNNING: TEST y los perfiles locales usan los mismos puertos; detenga su propietario.',
    );
  if (!names.includes(`supabase_db_${ctx.projectId}`))
    for (const port of [
      ctx.authPort,
      ctx.dbPort,
      ctx.shadowPort,
      ctx.studioPort,
      ctx.mailPort,
    ])
      if (!(await available(port)))
        throw new Error(`LOCAL_PORT_OCCUPIED_${port}`);
}

async function migrationFingerprint() {
  const hash = createHash('sha256');
  for (const name of (await readdir(join(root, 'supabase/migrations')))
    .filter((name) => name.endsWith('.sql'))
    .sort()) {
    hash
      .update(name)
      .update(await readFile(join(root, 'supabase/migrations', name)));
  }
  return hash.digest('hex');
}

async function preparationMatches(
  ctx,
  marker,
  fingerprint = migrationFingerprint,
) {
  return (
    marker?.projectId === ctx.projectId &&
    marker.migrations === (await fingerprint())
  );
}

export async function prepareWorkspaceSteps(ctx, operations) {
  // This small lifecycle is also tested with an independent event recorder.
  await operations.exclusive(ctx);
  await operations.sync(ctx);
  await operations.up(ctx);
  await operations.migrate(ctx);
  const seeded = await operations.seeded(ctx);
  if (!seeded) {
    await operations.seed(ctx);
    await operations.markSeeded(ctx);
  }
  await operations.build(ctx);
  await operations.markPrepared(ctx);
  return {
    projectId: ctx.projectId,
    status: 'PREPARED',
    seededNow: !seeded,
    ai: 'TEST_EXPLICIT',
    remoteCalls: 0,
  };
}

async function syncWorkspace(ctx) {
  await ownPath(ctx.projectDir, { directory: true });
  for (const name of ['migrations', 'templates']) {
    const destination = join(ctx.projectDir, 'supabase', name);
    await ownPath(destination, { directory: true });
    // Source additions/updates are copied; no reset or removal of data.
    await cp(join(root, 'supabase', name), destination, {
      recursive: true,
      dereference: false,
      filter: async (source, target) => {
        if ((await lstat(source)).isSymbolicLink())
          throw new Error('LOCAL_SOURCE_LINK');
        await ownPath(target);
        return true;
      },
    });
  }
  const path = join(ctx.projectDir, 'supabase/config.toml');
  await ownPath(path);
  await writeFile(
    path,
    buildLocalWorkspaceConfig(
      await readFile(join(root, 'supabase/config.toml'), 'utf8'),
      ctx,
    ),
  );
}

export async function prepareLocalWorkspace(profile = 'demo') {
  const ctx = localWorkspaceContext(profile);
  const lease = await reserve(ctx, 'prepare');
  try {
    const prepared = await prepareWorkspaceSteps(ctx, {
      exclusive: assertWorkspaceExclusive,
      sync: syncWorkspace,
      up,
      migrate,
      seed,
      seeded: async () => {
        const marker = await readJson(privatePath(ctx, 'seeded.json'));
        if (marker && marker.projectId !== ctx.projectId)
          throw new Error('LOCAL_SEED_IDENTITY_INVALID');
        return Boolean(marker);
      },
      markSeeded: () =>
        json(privatePath(ctx, 'seeded.json'), {
          projectId: ctx.projectId,
          seededAt: new Date().toISOString(),
        }),
      build: async () => {
        await run(process.execPath, [join(root, 'scripts/runner-doctor.mjs')], {
          env:
            process.platform === 'win32'
              ? { ALUNZA_DESKTOP_ENVELOPE: '1' }
              : {},
          inherit: true,
        });
        await buildApi();
        const state = await readState(ctx);
        await run(
          process.execPath,
          [join(root, 'node_modules/next/dist/bin/next'), 'build'],
          {
            cwd: join(root, 'apps/web'),
            env: localWebEnvironment(ctx, state),
            inherit: true,
          },
        );
      },
      markPrepared: async () =>
        json(privatePath(ctx, 'prepared.json'), {
          projectId: ctx.projectId,
          migrations: await migrationFingerprint(),
          preparedAt: new Date().toISOString(),
        }),
    });
    if (
      ctx.localReproduction &&
      (await readJson(privatePath(ctx, 'principal-ai.json')))
    )
      prepared.ai = 'AZURE';
    return prepared;
  } finally {
    await lease.release();
  }
}

export async function runWorkspaceServices(ctx, state, operations) {
  let api, web;
  let failure;
  let stage = 'preflight';
  try {
    await operations.exclusive(ctx);
    stage = 'supabase';
    await operations.up(ctx);
    stage = 'api';
    api = await operations.api(ctx, state);
    await api.start(`${ctx.apiUrl}/health/ready`);
    stage = 'web';
    web = operations.web(ctx, state);
    await web.start(`${ctx.webUrl}/acceso`);
    stage = 'serving';
    await operations.ready({ api, web });
    await operations.wait({ api, web });
  } catch (error) {
    await operations.failed?.({
      stage,
      apiStartup: api?.startupMeasurements ?? [],
      webStartup: web?.startupMeasurements ?? [],
      apiPhases: startupPhaseTimings(api?.output ?? ''),
    });
    failure = error;
  } finally {
    // Stop only children owned by this controller; preserve the database.
    const results = await Promise.allSettled([web?.stop(), api?.stop()]);
    if (results.some((result) => result.status === 'rejected'))
      failure = new Error('LOCAL_CONSUMER_STOP_FAILED', { cause: failure });
  }
  if (failure) throw failure;
}

export async function startLocalWorkspace(profile = 'demo') {
  const ctx = localWorkspaceContext(profile);
  const lease = await reserve(ctx, 'start');
  const session = {
    ...lease.owner,
    profile,
    status: 'STARTING',
    webUrl: ctx.webUrl,
    apiUrl: ctx.apiUrl,
    ai: 'TEST_EXPLICIT',
  };
  const sessionDirectory = privatePath(ctx, `sessions/${lease.owner.ownerId}`);
  const stopPath = join(sessionDirectory, 'stop-request.json');
  let failureStage;
  let stopping = false;
  const requestStop = () => {
    stopping = true;
  };
  process.once('SIGINT', requestStop);
  process.once('SIGTERM', requestStop);
  try {
    const aiMarker = ctx.localReproduction
      ? await readJson(privatePath(ctx, 'principal-ai.json'))
      : null;
    if (aiMarker) session.ai = 'AZURE';
    const prepared = await readJson(privatePath(ctx, 'prepared.json'));
    if (!(await preparationMatches(ctx, prepared)))
      throw new Error(
        'LOCAL_PREPARE_REQUIRED: ejecute npm run local:prepare para este perfil.',
      );
    await json(privatePath(ctx, 'session.json'), session);
    await ownPath(sessionDirectory, { directory: true });
    const state = await readState(ctx);
    await runWorkspaceServices(ctx, state, {
      exclusive: assertWorkspaceExclusive,
      up,
      api: async (target, runtime) => {
        const settings = {
          PRACTICE_RUNNER_PROVIDER: 'docker',
          EVALUATION_ENABLED: 'false',
          SIGNALS_WORKER_ENABLED: 'true',
        };
        if (!aiMarker)
          return testApi(target, runtime, target.webPort, settings);
        const { principalAzureEnvironment } =
          await import('./principal-ai.mjs');
        return nodeService([join(root, 'apps/api/dist/main.js')], {
          ...apiEnvironment(target, runtime),
          ...settings,
          ...(await principalAzureEnvironment(target, runtime, aiMarker)),
        });
      },
      web: (target, runtime) =>
        nodeService(
          [
            join(root, 'node_modules/next/dist/bin/next'),
            'start',
            '--hostname',
            '127.0.0.1',
            '--port',
            String(target.webPort),
          ],
          localWebEnvironment(target, runtime),
          join(root, 'apps/web'),
        ),
      ready: async () => {
        session.status = 'READY';
        session.readyAt = new Date().toISOString();
        await json(privatePath(ctx, 'session.json'), session);
        console.log(
          JSON.stringify({
            status: 'LOCAL_READY',
            profile,
            webUrl: ctx.webUrl,
            apiUrl: ctx.apiUrl,
            ai: session.ai,
          }),
        );
      },
      failed: async (diagnostic) => {
        failureStage = diagnostic.stage;
        await json(join(sessionDirectory, 'startup-failure.json'), diagnostic);
      },
      wait: async ({ api, web }) => {
        while (!stopping) {
          if (!api.running || !web.running)
            throw new Error('LOCAL_CONSUMER_EXITED');
          const requested = await readJson(stopPath);
          if (requested) {
            if (requested.ownerId !== lease.owner.ownerId)
              throw new Error('LOCAL_STOP_OWNER_INVALID');
            stopping = true;
          }
          if (!stopping) await delay(500);
        }
      },
    });
    // Supabase is retained after consumer shutdown. local:stop closes it below.
    session.status = 'STOPPED';
  } catch (error) {
    session.status = 'FAILED';
    if (
      failureStage &&
      failureStage !== 'preflight' &&
      ![
        'LOCAL_CONSUMER_EXITED',
        'LOCAL_CONSUMER_STOP_FAILED',
        'LOCAL_STOP_OWNER_INVALID',
      ].includes(error.message)
    ) {
      session.error = `LOCAL_SERVICE_FAILED (${failureStage})`;
      throw new Error(session.error, { cause: error });
    }
    session.error = redactDiagnostics(error.message);
    throw error;
  } finally {
    process.removeListener('SIGINT', requestStop);
    process.removeListener('SIGTERM', requestStop);
    session.endedAt = new Date().toISOString();
    await json(privatePath(ctx, 'session.json'), session);
    await lease.release();
  }
}

function processExists(pid) {
  if (!Number.isSafeInteger(pid) || pid < 1) return false;
  try {
    process.kill(pid, 0);
    return true;
  } catch (error) {
    return error.code === 'EPERM';
  }
}

export function assertRecoverableLocalOwner(ctx, owner, alive = processExists) {
  checkContext(ctx);
  if (
    !owner ||
    owner.projectId !== ctx.projectId ||
    ![
      'start',
      'prepare',
      'stop',
      ...(ctx.localVerification ? ['verification'] : []),
    ].includes(owner.purpose) ||
    !/^[a-f0-9-]{36}$/.test(owner.ownerId ?? '') ||
    !Number.isSafeInteger(owner.pid) ||
    owner.pid < 1 ||
    !Number.isFinite(Date.parse(owner.createdAt))
  )
    throw new Error('LOCAL_RECOVERY_OWNER_INVALID');
  if (alive(owner.pid)) throw new Error('LOCAL_RECOVERY_OWNER_ALIVE');
}

export async function recoverLocalWorkspace(profile = 'demo') {
  const ctx = localWorkspaceContext(profile);
  const owner = await readJson(localRuntimeLock);
  if (!owner) return { projectId: ctx.projectId, status: 'NO_LOCK' };
  assertRecoverableLocalOwner(ctx, owner);
  await assertWorkspaceExclusive(ctx);
  const snapshot = await readFile(localRuntimeLock, 'utf8');
  if (JSON.stringify(JSON.parse(snapshot)) !== JSON.stringify(owner))
    throw new Error('LOCAL_RECOVERY_OWNER_CHANGED');
  const archive = privatePath(ctx, `recovered-locks/${owner.ownerId}.json`);
  await ownPath(dirname(archive), { directory: true });
  await ownPath(archive);
  try {
    const file = await open(archive, 'wx', 0o600);
    try {
      await file.writeFile(snapshot);
    } finally {
      await file.close();
    }
  } catch (error) {
    if (
      error.code !== 'EEXIST' ||
      (await readFile(archive, 'utf8')) !== snapshot
    )
      throw error;
  }
  // Preserve the original owner record, then compare again before removing only
  // this new local profile's stale lock. Historical integration locks are untouched.
  assertRecoverableLocalOwner(ctx, owner);
  await assertWorkspaceExclusive(ctx);
  if ((await readFile(localRuntimeLock, 'utf8')) !== snapshot)
    throw new Error('LOCAL_RECOVERY_OWNER_CHANGED');
  await unlink(localRuntimeLock);
  await json(
    privatePath(ctx, `recovered-locks/${owner.ownerId}.receipt.json`),
    {
      projectId: ctx.projectId,
      ownerId: owner.ownerId,
      recoveredAt: new Date().toISOString(),
      dataPreserved: true,
    },
  );
  return {
    projectId: ctx.projectId,
    status: 'LOCK_RECOVERED',
    dataPreserved: true,
  };
}

async function healthyLocalEndpoint(url) {
  try {
    return (
      (await fetch(url, { signal: AbortSignal.timeout(2500) })).status === 200
    );
  } catch {
    return false;
  }
}

export async function inspectLocalWorkspace(
  profile = 'demo',
  {
    read = readJson,
    alive = processExists,
    healthy = healthyLocalEndpoint,
    fingerprint = migrationFingerprint,
  } = {},
) {
  const ctx = localWorkspaceContext(profile);
  const marker = await read(privatePath(ctx, 'prepared.json'));
  const prepared = await preparationMatches(ctx, marker, fingerprint);
  const session = await read(privatePath(ctx, 'session.json'));
  const owner = await read(localRuntimeLock);
  const ownsLock = owner?.projectId === ctx.projectId;
  const lockOwnerAlive = Boolean(owner && alive(owner.pid));
  const ownerAlive = Boolean(
    ownsLock &&
    lockOwnerAlive &&
    owner.purpose === 'start' &&
    owner.ownerId === session?.ownerId &&
    owner.pid === session?.pid,
  );
  const [apiReady, webReady] =
    ownerAlive && ['STARTING', 'READY'].includes(session.status)
      ? await Promise.all([
          healthy(`${ctx.apiUrl}/health/ready`),
          healthy(`${ctx.webUrl}/acceso`),
        ])
      : [false, false];
  let status = session?.status ?? 'NOT_STARTED';
  if (ownsLock && !lockOwnerAlive) status = 'STALE_OWNER';
  else if (ownsLock && owner.purpose === 'verification') status = 'VERIFYING';
  else if (ownsLock && owner.purpose === 'start' && !ownerAlive)
    status = 'STARTING';
  else if (!ownerAlive && ['STARTING', 'READY'].includes(status))
    status = 'STOPPED';
  else if (status === 'READY' && !(apiReady && webReady)) status = 'UNHEALTHY';
  return {
    profile,
    projectId: ctx.projectId,
    prepared,
    status,
    ownerAlive,
    lockProject: owner?.projectId ?? null,
    lockPurpose: owner?.purpose ?? null,
    lockOwnerAlive,
    webUrl: ctx.webUrl,
    apiUrl: ctx.apiUrl,
    apiReady,
    webReady,
    ai: ownerAlive
      ? (session?.ai ?? 'TEST_EXPLICIT')
      : ctx.localReproduction &&
          (await read(privatePath(ctx, 'principal-ai.json')))
        ? 'AZURE'
        : 'TEST_EXPLICIT',
  };
}

export async function stopLocalWorkspace(profile = 'demo') {
  const ctx = localWorkspaceContext(profile);
  const owner = await readJson(localRuntimeLock);
  if (owner) {
    if (ctx.localDemo) await assertBuildCheckout(ctx);
    const session = await readJson(privatePath(ctx, 'session.json'));
    if (
      owner.projectId !== ctx.projectId ||
      owner.ownerId !== session?.ownerId ||
      owner.purpose !== 'start'
    )
      throw new Error('LOCAL_OTHER_OWNER: no se detendrá otra sesión.');
    if (!processExists(owner.pid))
      throw new Error(
        'LOCAL_STALE_OWNER: inspeccione el cierre; no se retira automáticamente el lock.',
      );
    if (!/^[a-f0-9-]{36}$/.test(owner.ownerId))
      throw new Error('LOCAL_OWNER_INVALID');
    await json(
      privatePath(ctx, `sessions/${owner.ownerId}/stop-request.json`),
      { ownerId: owner.ownerId },
    );
    const deadline = Date.now() + 40_000;
    while (await readJson(localRuntimeLock)) {
      if (Date.now() > deadline) throw new Error('LOCAL_STOP_TIMEOUT');
      await delay(300);
    }
  }
  const lease = await reserve(ctx, 'stop');
  try {
    await assertBuildCheckout(ctx);
    await down(ctx);
    return { projectId: ctx.projectId, status: 'STOPPED', dataPreserved: true };
  } finally {
    await lease.release();
  }
}

async function main() {
  const [command, ...args] = process.argv.slice(2);
  if (
    command === 'ai-enable' &&
    args[0] === '--profile' &&
    args[1] === 'reproduction'
  ) {
    const ctx = localReproductionContext;
    const lease = await reserve(ctx, 'prepare');
    try {
      await assertWorkspaceExclusive(ctx);
      const { enablePrincipalAi } = await import('./principal-ai.mjs');
      console.log(JSON.stringify(await enablePrincipalAi(ctx, args.slice(2))));
    } finally {
      await lease.release();
    }
    return;
  }
  if (args.length && (args.length !== 2 || args[0] !== '--profile'))
    throw new Error(
      'Use prepare|start|status|stop|recover|credentials [--profile demo|verification|reproduction].',
    );
  const profile = args[1] ?? 'demo';
  const ctx = localWorkspaceContext(profile);
  if (command === 'credentials') {
    if (!process.stdout.isTTY)
      throw new Error('Credenciales sólo en terminal interactiva local.');
    console.log(
      'Password ficticio local:',
      (await readState(ctx)).fixturePassword,
    );
    return;
  }
  const action = {
    prepare: prepareLocalWorkspace,
    start: startLocalWorkspace,
    status: inspectLocalWorkspace,
    stop: stopLocalWorkspace,
    recover: recoverLocalWorkspace,
  }[command];
  if (!action) throw new Error('Comando local desconocido.');
  const result = await action(profile);
  if (result) console.log(JSON.stringify(result));
}

if (
  process.argv[1] &&
  import.meta.url === pathToFileURL(resolve(process.argv[1])).href
)
  main().catch((error) => {
    console.error(redactDiagnostics(error.message));
    process.exitCode = 1;
  });
