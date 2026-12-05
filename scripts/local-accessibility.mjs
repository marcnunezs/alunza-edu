import { randomUUID } from 'node:crypto';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import cypress from 'cypress';
import {
  assertDemoCheckState,
  validateDemoSnapshot,
} from './local-demo-check.mjs';
import {
  localDemoTarget,
  localDemoWorkspaceDirectory,
  localReproductionTarget,
  localReproductionWorkspaceDirectory,
} from './local-target.mjs';

const readJson = async (file) => JSON.parse(await readFile(file, 'utf8'));
const args = process.argv.slice(2);
const reproduce =
  args[0] === '--profile' && args[1] === 'reproduction' && args.length === 2;
if (args.length && !reproduce)
  throw new Error(
    'Uso: node scripts/local-accessibility.mjs [--profile reproduction]',
  );
const target = reproduce ? localReproductionTarget : localDemoTarget;
const workspace = reproduce
  ? localReproductionWorkspaceDirectory
  : localDemoWorkspaceDirectory;
const runtime = await readJson(join(workspace, '.local/runtime.json'));
assertDemoCheckState(runtime, target);
const snapshot = validateDemoSnapshot(
  await readJson(
    join(
      '.local/evidence',
      reproduce ? 'local-reproduction' : 'local-demo',
      'three-role-snapshot.json',
    ),
  ),
  target,
);
if (!snapshot.completed)
  throw new Error('Primero prepara la historia DEMO mediante local:check.');
const { users } = await readJson('fixtures/foundation/identity.json');
const fixture = {
  emails: Object.fromEntries(
    users.slice(0, 3).map((user) => [user.role, user.email]),
  ),
  editorPath: `/actividades/${snapshot.activityId}/ejercicios/${snapshot.assignmentId}`,
  classPath: `/clases/${snapshot.classId}`,
  attemptId: snapshot.attempts['failed-3'].attemptId,
  feedbackId: snapshot.feedbackId,
  dashboardPath: `/clases/${snapshot.classId}/tablero`,
  auditPath: `/administracion/organizaciones/${users[0].organizationId}/auditoria`,
};
const directory = '.local/reports/entrega-accesibilidad';
await mkdir(directory, { recursive: true });
const receipt = join(directory, randomUUID() + '.json');
process.env.ALUNZA_A11Y_REPORT = resolve(receipt);
process.env.CYPRESS_CRASH_REPORTS = '0';
const results = await cypress.run({
  browser: 'chrome',
  headless: true,
  runnerUi: false,
  record: false,
  quiet: true,
  configFile: 'tests/e2e/local-accessibility/cypress.config.cjs',
  config: { baseUrl: target.webUrl },
  env: {
    a11yPassword: runtime.fixturePassword,
    a11yFixture: fixture,
    a11yApi: target.apiUrl,
    a11yAuth: target.authUrl,
  },
});
const observations = await readJson(receipt).catch(() => []);
const cases = (results.runs ?? [])
  .flatMap((run) => run.tests ?? [])
  .map((test) => ({
    name: test.title.at(-1),
    state: test.state,
  }));
const passed =
  !results.failures &&
  cases.length === 5 &&
  cases.every((t) => t.state === 'passed') &&
  observations.length === 6;
const report = {
  observedAt: new Date().toISOString(),
  status: passed ? 'passed' : 'failed',
  projectId: target.projectId,
  runId: snapshot.runId,
  browser: results.browserVersion ?? null,
  axe: (await readJson('node_modules/axe-core/package.json')).version,
  cases,
  observations,
};
await writeFile(receipt, JSON.stringify(report, null, 2) + '\n');
console.log(JSON.stringify({ receipt, status: report.status, cases }));
if (!passed) process.exitCode = 1;
