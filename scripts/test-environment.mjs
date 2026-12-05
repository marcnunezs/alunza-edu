import { spawn } from 'node:child_process';
import { performance } from 'node:perf_hooks';
import {
  mkdir,
  cp,
  readFile,
  writeFile,
  open,
  unlink,
  rm,
  realpath,
  readdir,
} from 'node:fs/promises';
import { join, resolve } from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import pg from 'pg';
import { randomUUID } from 'node:crypto';
import {
  root,
  context,
  up,
  migrate,
  seed,
  readState,
  down,
  portAvailable,
  apiEnvironment,
  run,
  cli,
} from './local.mjs';
import {
  developmentTarget,
  submitVerificationTarget,
  submitVerificationWorkspaceDirectory,
} from './local-target.mjs';
import {
  integrationMode,
  integrationTarget,
  integrationWorkspace,
} from './integration-target.mjs';

const isolatedVerification = integrationMode === 'local-verification';
export const testContext = context(
  join(root, integrationWorkspace),
  integrationMode,
);
export const reportDirectory = join(root, '.local/reports/imp-00-05');

export function buildTestConfig(source, target = integrationTarget) {
  if (!source.includes(`project_id = "${developmentTarget.projectId}"`))
    throw new Error('La configuración fuente no pertenece al laboratorio.');
  let config = source.replace(
    `project_id = "${developmentTarget.projectId}"`,
    `project_id = "${target.projectId}"`,
  );
  for (const key of [
    'authPort',
    'dbPort',
    'shadowPort',
    'studioPort',
    'mailPort',
    'webPort',
  ])
    config = config.replaceAll(
      new RegExp(`\\b${developmentTarget[key]}\\b`, 'g'),
      String(target[key]),
    );
  return config;
}

export async function report(name, summary, group = 'imp-00-05') {
  if (!/^[a-z0-9-]+$/.test(name))
    throw new Error('Nombre de informe inválido.');
  if (
    ![
      'imp-00-05',
      'imp-00-06-08',
      'imp-01',
      'imp-02',
      'imp-03',
      'imp-03-submissions',
      'imp-04',
      'imp-05',
      'imp-06',
      'imp-07',
      'imp-08-02',
    ].includes(group)
  )
    throw new Error('Grupo de informe inválido.');
  const directory = join(root, '.local/reports', group);
  await mkdir(directory, { recursive: true });
  const content =
    JSON.stringify(
      { recordedAt: new Date().toISOString(), ...summary },
      null,
      2,
    ) + '\n';
  await mkdir(join(directory, 'history'), { recursive: true });
  await writeFile(
    join(directory, 'history', `${name}-${Date.now()}-${randomUUID()}.json`),
    content,
  );
  await writeFile(join(directory, `${name}.json`), content);
}

export async function withTestEnvironment(
  action,
  extraPorts = [],
  {
    upgradeFromFoundation = false,
    upgradeFromVersion,
    beforeUpgrade,
    submitVerification = false,
  } = {},
) {
  if (
    upgradeFromVersion &&
    (upgradeFromFoundation ||
      !/^\d{14}$/.test(upgradeFromVersion) ||
      typeof beforeUpgrade !== 'function')
  )
    throw new Error(
      'La actualización focal requiere una base y un fixture explícitos.',
    );
  const ctx = submitVerification
    ? context(
        join(root, submitVerificationWorkspaceDirectory),
        'submit-verification',
      )
    : testContext;
  await mkdir(join(root, '.local'), { recursive: true });
  if (
    resolve(await realpath(join(root, '.local'))) !==
    resolve(join(root, '.local'))
  )
    throw new Error(
      'La carpeta local del laboratorio no puede ser un enlace externo.',
    );
  const lockPath = join(
    root,
    submitVerification
      ? '.local/submit-verification.lock'
      : isolatedVerification
        ? '.local/local-runtime.lock'
        : '.local/integration.lock',
  );
  // The existing integration lock is also used by E2E: neither suite can mutate
  // the fixture or stop services while the other owns the test environment.
  const lock = await open(lockPath, 'wx');
  let owned = false;
  try {
    await lock.writeFile(
      isolatedVerification
        ? JSON.stringify({
            ownerId: randomUUID(),
            pid: process.pid,
            projectId: ctx.projectId,
            purpose: 'verification',
            createdAt: new Date().toISOString(),
          })
        : String(process.pid),
    );
    for (const port of [ctx.apiPort, ...extraPorts]) {
      if (!(await portAvailable(port)))
        throw new Error(
          `Puerto de prueba ${port} no disponible; no se tocarán procesos existentes.`,
        );
    }
    await mkdir(ctx.projectDir, { recursive: true });
    if (resolve(await realpath(ctx.projectDir)) !== resolve(ctx.projectDir))
      throw new Error(
        'El workspace de pruebas no puede ser un enlace externo.',
      );
    const supabaseDirectory = join(ctx.projectDir, 'supabase');
    await mkdir(supabaseDirectory, { recursive: true });
    if (
      resolve(await realpath(supabaseDirectory)) !== resolve(supabaseDirectory)
    )
      throw new Error(
        'El directorio Supabase de pruebas no puede ser un enlace externo.',
      );
    const configurationPath = join(supabaseDirectory, 'config.toml');
    try {
      if (
        resolve(await realpath(configurationPath)) !==
        resolve(configurationPath)
      )
        throw new Error(
          'La configuración de pruebas no puede ser un enlace externo.',
        );
    } catch (error) {
      if (error.code !== 'ENOENT') throw error;
    }
    const config = buildTestConfig(
      await readFile(join(root, 'supabase/config.toml'), 'utf8'),
      submitVerification ? submitVerificationTarget : integrationTarget,
    );
    await writeFile(configurationPath, config);
    // Replace only these owned source copies: removed migrations/tests must not
    // survive in the test workspace. Refuse links that escape the fixed path.
    for (const name of ['migrations', 'tests', 'templates']) {
      const target = join(ctx.projectDir, 'supabase', name);
      try {
        if (resolve(await realpath(target)) !== resolve(target))
          throw new Error(
            'La copia de pruebas no puede apuntar fuera de su ruta propia.',
          );
      } catch (error) {
        if (error.code !== 'ENOENT') throw error;
        if (
          resolve(await realpath(join(ctx.projectDir, 'supabase'))) !==
          resolve(join(ctx.projectDir, 'supabase'))
        )
          throw new Error(
            'El directorio de pruebas no puede ser un enlace externo.',
            { cause: error },
          );
      }
      await rm(target, { recursive: true, force: true });
      await cp(join(root, 'supabase', name), target, { recursive: true });
    }
    const deferredMigrations = upgradeFromVersion
      ? (await readdir(join(root, 'supabase/migrations')))
          .filter(
            (name) =>
              name.endsWith('.sql') && name.split('_')[0] > upgradeFromVersion,
          )
          .sort()
      : [];
    if (
      upgradeFromVersion &&
      (!deferredMigrations.length ||
        !(await readdir(join(root, 'supabase/migrations'))).some((name) =>
          name.startsWith(`${upgradeFromVersion}_`),
        ))
    )
      throw new Error('La base incremental solicitada no existe.');
    for (const name of deferredMigrations)
      await unlink(join(ctx.projectDir, 'supabase/migrations', name));
    owned = true;
    await up(ctx);
    await readState(ctx);
    // Explicit test commands reconstruct only this local fixture database. This
    // is intentionally separate from local:up, which never resets development.
    console.log(
      'Reconstruyendo la BD exclusiva de pruebas desde las migraciones actuales...',
    );
    // CLI 2.101 has both a global and a reset-local --version flag: invoking
    // it can return version text without resetting. Restrict the owned copy to
    // IMP-00 instead, then restore the incremental migration before migrate.
    const incrementalNames = (await readdir(join(root, 'supabase/migrations')))
      .filter(
        (name) =>
          name.endsWith('.sql') &&
          name !== '20260910185307_foundation_identity.sql',
      )
      .sort();
    if (upgradeFromFoundation)
      for (const name of incrementalNames)
        await unlink(join(ctx.projectDir, 'supabase/migrations', name));
    await cli(ctx, ['db', 'reset', '--local', '--no-seed', '--yes']);
    let foundationSnapshot;
    const snapshot = async () => {
      const currentState = await readState(ctx);
      const database = new pg.Client({
        connectionString: currentState.migrationUrl,
      });
      await database.connect();
      try {
        const records = await database.query(`
          SELECT 'organization' AS kind, id::text AS id, created_at FROM app.organizations
          UNION ALL SELECT 'profile', id::text, created_at FROM app.profiles
          UNION ALL SELECT 'membership', organization_id::text || '/' || user_id::text, created_at FROM app.organization_memberships
          ORDER BY kind,id`);
        return JSON.stringify(records.rows);
      } finally {
        await database.end();
      }
    };
    if (upgradeFromFoundation) {
      await seed(ctx, { academic: false });
      foundationSnapshot = await snapshot();
      if (JSON.parse(foundationSnapshot).length !== 14)
        throw new Error(
          'La base IMP-00 de actualización no contiene exclusivamente el fixture canónico.',
        );
      const foundationDatabase = new pg.Client({
        connectionString: (await readState(ctx)).migrationUrl,
      });
      await foundationDatabase.connect();
      try {
        const structure = await foundationDatabase.query(
          "SELECT count(*)::int count FROM information_schema.tables WHERE table_schema='app' AND table_type='BASE TABLE'",
        );
        if (structure.rows[0].count !== 3)
          throw new Error(
            'La actualización debe comenzar con las tres tablas de IMP-00.',
          );
      } finally {
        await foundationDatabase.end();
      }
      for (const name of incrementalNames)
        await cp(
          join(root, 'supabase/migrations', name),
          join(ctx.projectDir, 'supabase/migrations', name),
        );
    }
    let verifyUpgrade;
    if (upgradeFromVersion) {
      // Reset recreates the limited role. Configure its local runtime password
      // through the existing migration helper before starting the old API.
      await migrate(ctx);
      await seed(ctx, { academic: false });
      verifyUpgrade = await beforeUpgrade({ ctx, state: await readState(ctx) });
      if (typeof verifyUpgrade !== 'function')
        throw new Error('Falta verificación del fixture previo a migración.');
      for (const name of deferredMigrations)
        await cp(
          join(root, 'supabase/migrations', name),
          join(ctx.projectDir, 'supabase/migrations', name),
        );
    }
    await migrate(ctx);
    const upgrade = verifyUpgrade ? await verifyUpgrade() : undefined;
    if (upgradeFromFoundation) {
      if (foundationSnapshot !== (await snapshot()))
        throw new Error(
          'La migración cambió identidades o fechas de fundación existentes.',
        );
      await report(
        'migration-upgrade',
        {
          status: 'passed',
          from: '20260910185307',
          to: incrementalNames.at(-1)?.split('_')[0],
          preserved:
            'organization-profile-membership-identifiers-and-created-at',
        },
        'imp-01',
      );
    }
    await seed(ctx, { academic: false });
    await seed(ctx, { academic: false });
    return await action({ ctx, state: await readState(ctx), upgrade });
  } finally {
    try {
      if (owned) await down(ctx);
    } finally {
      await lock.close();
      await unlink(lockPath);
    }
  }
}

export function publicTestEnvironment(state) {
  return {
    ALUNZA_E2E_BUILD: '1',
    ...(isolatedVerification ? { ALUNZA_LOCAL_VERIFICATION_BUILD: '1' } : {}),
    NEXT_PUBLIC_API_BASE_URL: integrationTarget.apiUrl,
    NEXT_PUBLIC_SUPABASE_URL: state.authUrl,
    NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY: state.publishableKey,
    NEXT_TELEMETRY_DISABLED: '1',
  };
}

export function nodeService(
  args,
  environment,
  cwd = root,
  { spawnProcess = spawn } = {},
) {
  let child;
  let spawnError;
  let output = '';
  const startupMeasurements = [];
  return {
    get startupMeasurements() {
      return [...startupMeasurements];
    },
    get output() {
      return output;
    },
    get running() {
      return (
        !!child &&
        !spawnError &&
        child.exitCode === null &&
        child.signalCode === null
      );
    },
    async start(url) {
      const startedAt = performance.now();
      let status = 'FAILED';
      let failureCode = 'PROCESS_SPAWN_FAILED';
      try {
        if (!this.running) {
          spawnError = undefined;
          child = spawnProcess(process.execPath, args, {
            cwd,
            windowsHide: true,
            env: {
              PATH: process.env.PATH,
              SystemRoot: process.env.SystemRoot,
              USERPROFILE: process.env.USERPROFILE,
              HOME: process.env.HOME,
              TEMP: process.env.TEMP,
              TMP: process.env.TMP,
              ...environment,
            },
            stdio: ['ignore', 'pipe', 'pipe'],
          });
          child.stdout.on('data', (chunk) => {
            output += chunk;
          });
          child.stderr.on('data', (chunk) => {
            output += chunk;
          });
          child.on('error', (error) => {
            spawnError = error;
          });
        }
        failureCode = 'READINESS_FAILED';
        try {
          await this.wait(url, 200);
        } catch (error) {
          if (spawnError) failureCode = 'PROCESS_SPAWN_FAILED';
          else if (!this.running) failureCode = 'PROCESS_EXITED';
          throw error;
        }
        status = 'READY';
      } finally {
        const durationMs =
          Math.round((performance.now() - startedAt) * 100) / 100;
        startupMeasurements.push({
          status,
          readyMs: status === 'READY' ? durationMs : null,
          durationMs,
          timeoutMs: 30_000,
          failureCode: status === 'READY' ? null : failureCode,
          at: new Date().toISOString(),
        });
      }
    },
    async wait(url, expectedStatus, timeout = 30_000) {
      const deadline = Date.now() + timeout;
      while (Date.now() < deadline) {
        if (!this.running)
          throw new Error('El proceso de prueba terminó antes de responder.');
        try {
          const response = await fetch(url, {
            signal: AbortSignal.timeout(2500),
          });
          if (response.status === expectedStatus) return;
        } catch {
          /* Wait only for the owned process and bounded dependency startup. */
        }
        await delay(200);
      }
      throw new Error(
        `No se obtuvo HTTP ${expectedStatus} en ${new URL(url).pathname}.`,
      );
    },
    async stop() {
      if (!this.running) return;
      const stopped = new Promise((resolveExit) =>
        child.once('exit', resolveExit),
      );
      child.kill('SIGTERM');
      await Promise.race([stopped, delay(5000)]);
      if (this.running) {
        child.kill('SIGKILL');
        await Promise.race([stopped, delay(2000)]);
      }
      if (this.running)
        throw new Error('No se pudo detener el proceso de prueba propio.');
    },
  };
}

export function testApi(ctx, state, webPort = ctx.webPort, overrides = {}) {
  return nodeService([join(root, 'tests/materials-api.cjs')], {
    ...apiEnvironment(ctx, state),
    ...(ctx.localReproduction &&
    process.env.ALUNZA_REPRODUCTION_INSTANCE === 'paquete-paralelo'
      ? { ALUNZA_REPRODUCTION_INSTANCE: 'paquete-paralelo' }
      : {}),
    APP_ORIGIN: `http://127.0.0.1:${webPort}`,
    ALLOWED_ORIGINS: `http://127.0.0.1:${webPort}`,
    INVITATION_CALLBACK_URL: `http://127.0.0.1:${webPort}/acceso/invitacion`,
    ...overrides,
  });
}

export async function buildApi() {
  for (const configuration of [
    'packages/contracts/tsconfig.json',
    'packages/runner/tsconfig.json',
    'packages/ai/tsconfig.json',
    'apps/api/tsconfig.build.json',
  ]) {
    await run(
      process.execPath,
      [join(root, 'node_modules/typescript/bin/tsc'), '-p', configuration],
      { inherit: true },
    );
  }
}
