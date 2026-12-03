import { randomUUID } from 'node:crypto';
import { mkdir, readFile, unlink, writeFile } from 'node:fs/promises';
import { join, relative } from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import pg from 'pg';
import { createClient } from '@supabase/supabase-js';
import { verifyIdentityRecovery } from './identity-recovery.mjs';
import { verifyMaterialsRecovery } from './materials-recovery.mjs';
import {
  verifyHelpRecovery,
  verifyHelpAdmissionOutage,
} from './help-recovery.mjs';
import {
  installIdentityFaultFixture,
  removeIdentityFaultFixture,
} from './identity-fault-fixture.mjs';
import { root, run, cli, redactDiagnostics, applicationUrl } from './local.mjs';
import { runDockerPreparedConcurrency } from '../tests/integration/docker-prepared-sql.mjs';
import { captureSignalCandidate } from './signals-candidate.mjs';
import {
  withTestEnvironment,
  testApi,
  buildApi,
  report,
} from './test-environment.mjs';

const checks = {};

async function waitForDatabase(state) {
  const deadline = Date.now() + 60_000;
  while (Date.now() < deadline) {
    const client = new pg.Client({
      connectionString: state.migrationUrl,
      connectionTimeoutMillis: 2000,
      query_timeout: 2000,
    });
    client.on('error', () => undefined);
    try {
      await client.connect();
      await client.query('SELECT 1');
      return;
    } catch {
      // Starting the container does not mean PostgreSQL accepts connections yet.
    } finally {
      await client.end();
    }
    await delay(500);
  }
  throw new Error('La BD de pruebas no se recuperó para retirar el fixture.');
}

async function main({ ctx, state }) {
  checks.projectId = ctx.projectId;
  checks.testProfile = ctx.localVerification ? 'local-verification' : 'test';
  if (ctx.localVerification) {
    const before = await captureSignalCandidate('local-integration-before');
    checks.sourceDigestBefore = before.sourceDigest;
  }
  const databaseContainer = `supabase_db_${ctx.projectId}`;
  const httpResultsPath = join(
    root,
    '.local',
    `integration-${randomUUID()}.json`,
  );
  const api = testApi(ctx, state);
  let dbStopped = false;
  let faultsInstalled = false;
  let failure;
  try {
    await installIdentityFaultFixture(state);
    faultsInstalled = true;
    await buildApi();
    await api.start(`http://127.0.0.1:${ctx.apiPort}/health/ready`);
    const baseUrl = `http://127.0.0.1:${ctx.apiPort}`;
    await api.wait(`${baseUrl}/health/ready`, 200);
    const httpTests = await run(
      process.execPath,
      [
        '--experimental-vm-modules',
        join(root, 'node_modules/jest/bin/jest.js'),
        '--config',
        'tests/jest.integration.cjs',
        '--runInBand',
        '--json',
        '--outputFile',
        httpResultsPath,
      ],
      {
        env: { ALUNZA_TEST_STATE: ctx.statePath, ALUNZA_TEST_API_URL: baseUrl },
        allowFailure: true,
      },
    );
    let inventory = [];
    try {
      const result = JSON.parse(await readFile(httpResultsPath, 'utf8'));
      checks.http = {
        passed: result.numPassedTests,
        failed: result.numFailedTests,
        pending: result.numPendingTests,
        total: result.numTotalTests,
      };
      inventory = result.testResults.flatMap((suite) =>
        suite.assertionResults.map((test) => ({
          suite: relative(root, suite.name).replaceAll('\\', '/'),
          name: test.fullName,
          status: test.status,
        })),
      );
    } catch (error) {
      if (error.code !== 'ENOENT') throw error;
    } finally {
      await unlink(httpResultsPath).catch((error) => {
        if (error.code !== 'ENOENT') throw error;
      });
    }
    const httpPassed =
      httpTests.code === 0 &&
      inventory.length > 0 &&
      checks.http?.passed === inventory.length &&
      checks.http.total === inventory.length;
    if (httpPassed)
      console.log(redactDiagnostics(httpTests.stdout + httpTests.stderr));
    await report(
      'integration-http-cases',
      {
        projectId: ctx.projectId,
        testProfile: checks.testProfile,
        sourceDigestBefore: checks.sourceDigestBefore ?? null,
        status: httpPassed ? 'passed' : 'failed',
        counts: checks.http ?? null,
        cases: inventory,
      },
      'imp-07',
    );
    const sqlTests = await cli(ctx, ['test', 'db'], { allowFailure: true });
    const sqlOutput = sqlTests.stdout + sqlTests.stderr;
    const sqlSummary = sqlOutput.match(/Files=(\d+),\s*Tests=(\d+)/);
    checks.sql = sqlSummary
      ? {
          files: Number(sqlSummary[1]),
          assertions: Number(sqlSummary[2]),
          status: sqlTests.code === 0 ? 'passed' : 'failed',
        }
      : null;
    if (sqlTests.code === 0) console.log(sqlTests.stdout);
    if (!httpPassed || sqlTests.code !== 0 || !checks.sql) {
      const error = new Error(
        'Falló la verificación HTTP o pgTAP del perfil de integración.',
      );
      error.output = [
        error.message,
        !httpPassed ? httpTests.stdout + httpTests.stderr : '',
        sqlTests.code !== 0 ? sqlOutput : '',
      ].join('\n');
      throw error;
    }
    await report(
      'recovery',
      await verifyMaterialsRecovery({ ctx, state, api }),
      'imp-04',
    );
    await report(
      'help-recovery',
      await verifyHelpRecovery({ ctx, state, api }),
      'imp-04',
    );
    const replicaClients = [
      new pg.Client({ connectionString: state.migrationUrl }),
      new pg.Client({ connectionString: applicationUrl(ctx, state) }),
      new pg.Client({ connectionString: applicationUrl(ctx, state) }),
    ];
    try {
      await Promise.all(replicaClients.map((client) => client.connect()));
      checks.dockerPreparedConcurrency = await runDockerPreparedConcurrency({
        admin: replicaClients[0],
        first: replicaClients[1],
        second: replicaClients[2],
      });
    } finally {
      await Promise.allSettled(replicaClients.map((client) => client.end()));
    }
    const advisors = await cli(ctx, [
      'db',
      'advisors',
      '--local',
      '--type',
      'security',
      '--level',
      'warn',
      '--fail-on',
      'error',
    ]);
    await report(
      'security-advisors',
      {
        status: 'passed',
        environment: 'isolated-local',
        output: redactDiagnostics(advisors.stdout + advisors.stderr),
      },
      'imp-02',
    );
    await report(
      'recovery',
      await verifyIdentityRecovery({ ctx, state, api }),
      'imp-01',
    );
    const fixture = JSON.parse(
      await readFile(join(root, 'fixtures/foundation/identity.json'), 'utf8'),
    );
    const auth = createClient(state.authUrl, state.publishableKey, {
      auth: { persistSession: false, autoRefreshToken: false },
    });
    const login = await auth.auth.signInWithPassword({
      email: fixture.users[0].email,
      password: state.fixturePassword,
    });
    if (login.error || !login.data.session)
      throw new Error('No se obtuvo sesión para prueba de caída de BD.');
    const accessToken = login.data.session.access_token;
    console.log('Probando caída real de la BD exclusiva de pruebas...');
    await run('docker', ['stop', databaseContainer]);
    dbStopped = true;
    await api.wait(`${baseUrl}/health/ready`, 503);
    await api.wait(`${baseUrl}/health/live`, 200);
    const unavailable = await fetch(`${baseUrl}/api/v1/me`, {
      headers: { Authorization: `Bearer ${accessToken}` },
      signal: AbortSignal.timeout(8000),
    });
    if (
      unavailable.status !== 503 ||
      (await unavailable.json()).error?.code !== 'PERSISTENCE_UNAVAILABLE'
    )
      throw new Error(
        'La consulta protegida no informó correctamente la caída de BD.',
      );
    await run('docker', ['start', databaseContainer]);
    dbStopped = false;
    await api.wait(`${baseUrl}/health/ready`, 200, 60_000);
    const recovered = await fetch(`${baseUrl}/api/v1/me`, {
      headers: { Authorization: `Bearer ${accessToken}` },
      signal: AbortSignal.timeout(8000),
    });
    if (recovered.status !== 200)
      throw new Error('Consulta protegida no se recuperó tras restaurar BD.');
    await report(
      'help-postgres-outage',
      await verifyHelpAdmissionOutage({
        state,
        stopDatabase: async () => {
          await run('docker', ['stop', databaseContainer]);
          dbStopped = true;
        },
        startDatabase: async () => {
          await run('docker', ['start', databaseContainer]);
          dbStopped = false;
          await waitForDatabase(state);
        },
      }),
      'imp-04',
    );
    for (const secret of [
      state.applicationPassword,
      state.fixturePassword,
      state.authAdminKey,
      state.migrationUrl,
      accessToken,
      'IMP02_PRIVATE_EXPECTATION_DO_NOT_EXPOSE',
      'IMP03_HIDDEN_SENTINEL',
      'IMP04_HELP_HIDDEN_SENTINEL',
      'hidden-value-7-8',
    ]) {
      if (api.output.includes(secret))
        throw new Error('Un secreto apareció en logs de la API.');
    }
    const requestLogs = api.output.split(/\r?\n/).flatMap((line) => {
      try {
        return [JSON.parse(line)];
      } catch {
        return [];
      }
    });
    const disabledRequests = [
      ...(httpTests.stdout + httpTests.stderr).matchAll(
        /HU001_DISABLED_REQUEST=([a-f0-9-]{36})/g,
      ),
    ];
    const denialLogs = requestLogs.filter(
      (entry) =>
        entry.requestId === disabledRequests[0]?.[1] &&
        entry.path === '/api/v1/me' &&
        entry.method === 'GET' &&
        entry.status === 403,
    );
    const safeLogFields = [
      'timestamp',
      'environment',
      'release',
      'method',
      'path',
      'requestId',
      'status',
      'durationMs',
    ];
    if (
      disabledRequests.length !== 1 ||
      denialLogs.length !== 1 ||
      Object.keys(denialLogs[0]).some((field) => !safeLogFields.includes(field))
    )
      throw new Error(
        'No se pudo correlacionar el registro seguro con el rechazo de la cuenta DISABLED.',
      );
    await mkdir(join(root, '.local/evidence'), { recursive: true });
    await writeFile(
      join(root, '.local/evidence/integration-api.log'),
      api.output,
    );
    if (ctx.localVerification) {
      const after = await captureSignalCandidate('local-integration-after');
      checks.sourceDigestAfter = after.sourceDigest;
      if (checks.sourceDigestBefore !== checks.sourceDigestAfter)
        throw new Error('Las fuentes cambiaron durante la integración local.');
    }
    console.log(
      'Integración real, RLS, fallos de BD y recuperación comprobados.',
    );
  } catch (error) {
    let output = `${error.output ?? error.message}\n${api.output}`;
    for (const value of [
      state.applicationPassword,
      state.fixturePassword,
      state.authAdminKey,
      state.migrationUrl,
    ])
      if (value) output = output.split(value).join('[redacted]');
    error.output = redactDiagnostics(output);
    failure = error;
  } finally {
    const cleanup = [
      async () => {
        if (dbStopped) await run('docker', ['start', databaseContainer]);
      },
      () => api.stop(),
      async () => {
        if (faultsInstalled) {
          await waitForDatabase(state);
          await removeIdentityFaultFixture(state);
        }
      },
    ];
    for (const action of cleanup) {
      try {
        await action();
      } catch (error) {
        const diagnostic = redactDiagnostics(error.message);
        if (failure)
          failure.output = `${failure.output ?? failure.message}\nFallo adicional durante limpieza: ${diagnostic}`;
        else failure = new Error(`Falló la limpieza: ${diagnostic}`);
      }
    }
  }
  if (failure) throw failure;
}
try {
  await withTestEnvironment(main, [], { upgradeFromFoundation: true });
  await report(
    'integration',
    {
      status: 'passed',
      infrastructure: 'real-local-supabase',
      cleanup: 'completed',
    },
    'imp-01',
  );
  await report(
    'integration',
    {
      status: 'passed',
      infrastructure: 'real-local-supabase',
      coverage: 'foundation, identity, academic, adversarial, pgTAP, recovery',
      cleanup: 'completed',
    },
    'imp-02',
  );
  await report(
    'integration',
    {
      status: 'passed',
      infrastructure: 'real-local-supabase-and-docker',
      coverage:
        'foundation, identity, academic, RUN, SUBMIT, history, progress, adversarial, pgTAP, recovery',
      checks,
      cleanup: 'completed',
    },
    'imp-03-submissions',
  );
  await report(
    'integration',
    {
      status: 'passed',
      infrastructure: 'real-local-supabase-and-docker',
      scope:
        'teacher-dashboard-personal-progress-persistent-signals-with-existing-domain-regressions',
      checks,
      cleanup: 'completed',
      publicSignalsEndpoints: true,
      teacherReviewImplemented: true,
    },
    'imp-05',
  );
} catch (error) {
  await report('integration', { status: 'failed' }, 'imp-05');
  await report(
    'integration',
    { status: 'failed', azureRemote: 'not-tested' },
    'imp-04',
  );
  await report('integration', { status: 'failed' }, 'imp-03-submissions');
  await report('integration', { status: 'failed' }, 'imp-01');
  await report('integration', { status: 'failed' }, 'imp-02');
  console.error('Integración fallida; consultar diagnóstico local saneado.');
  await mkdir(join(root, '.local'), { recursive: true });
  await writeFile(
    join(root, '.local/integration-error.log'),
    redactDiagnostics(error.output ?? error.message),
    { mode: 0o600 },
  );
  process.exitCode = 1;
}
if (process.exitCode !== 1)
  await report(
    'integration',
    {
      status: 'passed',
      infrastructure: 'real-local-auth-api-storage-pgvector',
      embeddings: 'explicit-test-double',
      azureRemote: 'not-tested',
      checks,
      cleanup: 'completed',
    },
    'imp-04',
  );
await report(
  'integration',
  {
    status: process.exitCode === 1 ? 'failed' : 'passed',
    checks,
    azureRemote: 'not-tested',
    sandboxRemote: 'not-tested',
  },
  'imp-05',
);
