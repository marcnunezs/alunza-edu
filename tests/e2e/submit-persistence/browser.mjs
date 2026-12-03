import cypress from 'cypress';
import { writeFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { root } from '../../../scripts/local.mjs';
import config from './cypress.config.cjs';

// Cypress 16 can terminate when switching specs in Chrome on Windows. Use
// separate browser processes against the same disposable API and database.
const results = [];
for (const spec of [config.e2e.specPattern].flat()) {
  results.push(
    await cypress.run({
      project: root,
      configFile: 'tests/e2e/submit-persistence/cypress.config.cjs',
      spec,
      browser: 'chrome',
      headless: true,
      runnerUi: false,
      quiet: true,
      record: false,
    }),
  );
}
const tests = results.flatMap((result) =>
  (result.runs ?? []).flatMap((run) => run.tests ?? []),
);
const missingRun = results.find((result) => 'failures' in result);
const browser = results.find((result) => result.browserName);
const admission = process.env.ALUNZA_SUBMIT_SUITE === 'admission';
const expected = admission
  ? ['CLOSE-BEFORE', 'CLOSE-AFTER', 'INVALID-INPUT']
  : ['RF-010/011/014'];
const cases = expected.map((id) => {
  const matching = tests.filter((test) => test.title.at(-1)?.includes(id));
  return {
    id,
    status: matching.length === 1 ? matching[0].state : 'missing-or-duplicate',
  };
});
const passed =
  !missingRun &&
  results.every(
    (result) => result.browserName === 'chrome' && result.totalFailed === 0,
  ) &&
  tests.length === expected.length &&
  cases.every((test) => test.status === 'passed');
const error = tests.find((test) => test.state === 'failed')?.displayError || '';
// Raw Cypress output can include HTTP bodies and credentials.
const location = error.match(
  /(?:flow|closure|invalid-input)\.cy\.ts:(\d+):\d+/,
);
const command = error.match(/\bcy\.(\w{1,24})\(\)/);
const task = error.match(
  /(?:submit|admission):(arm|begin|wait-admitted|release|facts|cleanup|end|activity)\b/,
);
const status = error.match(
  /expected (\d{1,3}) to (?:deeply )?equal (\d{1,3})/i,
);
const evidence = {
  status: passed ? 'passed' : 'failed',
  browser: browser?.browserName ?? null,
  browserVersion: browser?.browserVersion ?? null,
  passed: tests.filter((test) => test.state === 'passed').length,
  total: tests.length,
  cases,
  ...(missingRun
    ? {
        runnerResult:
          missingRun.message === 'Could not find Cypress test run results'
            ? 'missing-results'
            : 'incomplete-run',
      }
    : {}),
  failureLine: location ? Number(location[1]) : null,
  ...(passed
    ? {}
    : {
        command: command?.[1] ?? null,
        task: task?.[1] ?? null,
        assertion: status
          ? { observed: Number(status[1]), expected: Number(status[2]) }
          : null,
        selector: error.match(/\[data-cy=["']([\w-]+)["']\]/)?.[1] ?? null,
        fixtureError:
          error.match(
            /\b(?:SUBMIT_(?:TEST|DATABASE)|ADMISSION)_[A-Z_]+\b/,
          )?.[0] ?? null,
      }),
  failureKind: passed
    ? null
    : /timed out/i.test(error)
      ? 'timeout'
      : tests.length
        ? 'test'
        : 'runner',
};
await writeFile(
  join(dirname(process.env.ALUNZA_SUBMIT_COUNTER_PATH), 'result.json'),
  JSON.stringify(evidence),
);
if (!passed) process.exitCode = 1;
