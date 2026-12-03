import { readFile } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { root, run } from './local.mjs';
import {
  assertRecoveryCheckState,
  validateRestoredSnapshot,
} from './local-demo-check.mjs';

const marker = 'ALUNZA_RECOVERY_BROWSER_RESULT ';
const spec = 'tests/e2e/local-recovery/roles.cy.ts';

// Cypress errors may embed credentials, response bodies, or rendered text.
// Emit only the spec location and one of a fixed set of failure categories.
export function browserFailureLocation(test, role, source) {
  const error = String(test?.displayError ?? '');
  const lines = source.split(/\r?\n/);
  const location = error.match(/roles\.cy\.ts:(\d{1,6})(?::(\d{1,6}))?/);
  const line = Number(location?.[1]);
  const hasLocation = line >= 1 && line <= lines.length;
  const declaration =
    lines.findIndex((text) => text.includes(`it('${role} `)) + 1;
  return {
    file: spec,
    line: hasLocation ? line : declaration || null,
    location: hasLocation ? 'failure' : 'test-declaration',
    category: error.includes('LOCAL_RECOVERY_BROWSER_WRONG_ORIGIN')
      ? 'wrong-origin'
      : /timed out|timeout/i.test(error)
        ? 'timeout'
        : /AssertionError|expected/i.test(error)
          ? 'assertion'
          : test
            ? 'browser-error'
            : 'missing-test',
  };
}

export async function runRestoredBrowserCheck({ state, snapshot }) {
  const target = assertRecoveryCheckState(state);
  validateRestoredSnapshot(snapshot);
  const { users } = JSON.parse(
    await readFile(join(root, 'fixtures/foundation/identity.json'), 'utf8'),
  );
  const data = {
    projectId: target.projectId,
    classId: snapshot.classId,
    activityId: snapshot.activityId,
    exportId: snapshot.exportId,
    studentId: users[2].id,
    organizationId: users[0].organizationId,
    attempts: Object.values(snapshot.attempts).map((entry) => entry.attemptId),
    emails: {
      admin: users[0].email,
      teacher: users[1].email,
      student: users[2].email,
    },
  };
  // Password is confined to the child environment and Cypress' private cy.env.
  // Keep raw Cypress output out of the report even when startup fails.
  const child = await run(
    process.execPath,
    [join(root, 'scripts/local-recovery-roles-browser.mjs')],
    {
      allowFailure: true,
      env: {
        ALUNZA_RECOVERY_BROWSER_FIXTURE: JSON.stringify(data),
        ALUNZA_RECOVERY_BROWSER_PASSWORD: state.fixturePassword,
        CYPRESS_CRASH_REPORTS: '0',
      },
    },
  );
  const result = child.stdout
    .split(/\r?\n/)
    .findLast((s) => s.startsWith(marker));
  if (!result) throw new Error('LOCAL_RECOVERY_BROWSER_START_FAILED');
  return JSON.parse(result.slice(marker.length));
}

if (
  process.argv[1] &&
  import.meta.url === pathToFileURL(resolve(process.argv[1])).href
) {
  const { default: cypress } = await import('cypress');
  const result = await cypress.run({
    project: root,
    configFile: 'tests/e2e/local-recovery/cypress.config.cjs',
    spec,
    browser: 'chrome',
    headless: true,
    runnerUi: false,
    quiet: true,
    record: false,
  });
  const tests = (result.runs ?? []).flatMap((s) => s.tests ?? []);
  const roles = Object.fromEntries(
    ['STUDENT', 'TEACHER', 'ADMIN'].map((role) => [
      role,
      tests.find((t) => t.title.at(-1).startsWith(role + ' '))?.state ??
        'missing',
    ]),
  );
  const passed =
    tests.length === 3 &&
    !result.failures &&
    Object.values(roles).every((state) => state === 'passed');
  const source = await readFile(join(root, spec), 'utf8');
  const failures = Object.fromEntries(
    Object.entries(roles)
      .filter(([, state]) => state !== 'passed')
      .map(([role]) => [
        role,
        browserFailureLocation(
          tests.find((t) => t.title.at(-1).startsWith(role + ' ')),
          role,
          source,
        ),
      ]),
  );
  console.log(
    marker +
      JSON.stringify({
        status: passed ? 'passed' : 'failed',
        webOrigin: 'http://127.0.0.1:3330',
        roles,
        failures,
        browser: result.browserName ?? null,
        browserVersion: result.browserVersion ?? null,
      }),
  );
  if (!passed) process.exitCode = 1;
}
