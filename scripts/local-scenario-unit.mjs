import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { mkdtemp, readFile, rm, rmdir, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, join, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';
import { readCoverageCandidate } from './quality-coverage.mjs';

const root = dirname(dirname(fileURLToPath(import.meta.url)));
const output = process.argv[2];
assert.ok(
  output && process.argv.length === 3,
  'Indica la ruta para el recibo JSON.',
);
const matrix = JSON.parse(
  await readFile(join(root, 'docs/work/IMP-07-coverage-matrix.json'), 'utf8'),
);
const checks = matrix.entries
  .filter((row) => row.kind === 'scenario')
  .flatMap((row) => row.checks.filter((check) => check.level === 'unit'));
const groups = [
  ['apps/api/', 'apps/api/jest.config.cjs'],
  ['apps/web/', 'apps/web/jest.config.cjs'],
  ['tests/ai/', 'tests/ai/jest.unit.cjs'],
  ['tests/runner/', 'tests/runner/jest.config.cjs'],
  ['tests/', 'tests/jest.contracts.cjs'],
];
const suites = new Map(groups.map(([, config]) => [config, []]));
for (const path of new Set(checks.map((check) => check.path))) {
  if (/vercel-|remote-driver/.test(path)) continue;
  const config = groups.find(([prefix]) => path.startsWith(prefix))?.[1];
  assert.ok(config, `Falta el grupo de pruebas de ${path}`);
  suites.get(config).push(path);
}
const before = await readCoverageCandidate(root);
const tmp = await mkdtemp(join(tmpdir(), 'alunza-scenario-unit-'));
const file = join(tmp, 'jest.json');
const cases = [];
try {
  for (const [config, paths] of suites) {
    if (!paths.length) continue;
    const result = await promisify(execFile)(
      process.execPath,
      [
        '--experimental-vm-modules',
        join(root, 'node_modules/jest/bin/jest.js'),
        '--config',
        config,
        '--runInBand',
        '--json',
        '--outputFile',
        file,
        '--runTestsByPath',
        ...paths,
      ],
      { cwd: root, windowsHide: true, maxBuffer: 1024 * 1024 * 8 },
    ).catch((error) => error);
    if (result.code && result.code !== 1) throw result;
    const run = JSON.parse(await readFile(file, 'utf8'));
    const observed = run.testResults.map((suite) =>
      relative(root, suite.name).replaceAll('\\', '/'),
    );
    assert.deepEqual([...observed].sort(), [...paths].sort());
    for (const [index, suite] of run.testResults.entries()) {
      assert.ok(suite.assertionResults.length);
      cases.push(
        ...suite.assertionResults.map((test) => ({
          suite: observed[index],
          name: test.fullName,
          status: test.status,
        })),
      );
    }
    await rm(file);
  }
} finally {
  await rm(file, { force: true });
  await rmdir(tmp);
}
const after = await readCoverageCandidate(root);
assert.equal(
  after.sourceDigest,
  before.sourceDigest,
  'Las fuentes cambiaron durante las pruebas unitarias.',
);
const report = {
  recordedAt: new Date().toISOString(),
  scope: 'local-scenario-unit',
  sourceDigestBefore: before.sourceDigest,
  sourceDigestAfter: after.sourceDigest,
  cases,
};
await writeFile(resolve(output), JSON.stringify(report, null, 2) + '\n');
console.log(
  JSON.stringify({
    total: cases.length,
    passed: cases.filter((t) => t.status === 'passed').length,
    sourceDigest: before.sourceDigest,
  }),
);
if (!cases.every((t) => t.status === 'passed')) process.exitCode = 1;
