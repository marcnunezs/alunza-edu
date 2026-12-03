import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFile, writeFile } from 'node:fs/promises';
import { basename } from 'node:path';
import { parseArgs } from 'node:util';
import { format } from 'prettier';
import inventory from './e2e-inventory.cjs';

const project = 'alunza-edu-laboratorio-verification';
const digest = (bytes) => createHash('sha256').update(bytes).digest('hex');
const { values } = parseArgs({
  options: {
    http: { type: 'string', multiple: true },
    chrome: { type: 'string', multiple: true },
    unit: { type: 'string' },
    pgtap: { type: 'string' },
    'sql-log': { type: 'string' },
    'sql-jest': { type: 'string' },
    output: { type: 'string' },
  },
});
const matrix = JSON.parse(
  await readFile(
    new URL('../docs/work/IMP-07-coverage-matrix.json', import.meta.url),
    'utf8',
  ),
);
const receipts = [];
async function receipt(path, label) {
  if (!path) return;
  const bytes = await readFile(path);
  const report = JSON.parse(bytes.toString('utf8').replace(/^\uFEFF/, ''));
  assert.equal(
    report.projectId,
    project,
    'El recibo corresponde a otro perfil.',
  );
  receipts.push([
    label,
    basename(path),
    digest(bytes),
    report.sourceDigestBefore ??
      report.sqlDigest ??
      report.runId ??
      'Versión documentada en el anexo funcional',
  ]);
  return report;
}
async function readSeries(paths = [], label) {
  const runs = [];
  for (const [index, path] of paths.entries()) {
    const report = await receipt(
      path,
      paths.length > 1 ? label + ' ' + (index + 1) : label,
    );
    assert.equal(report.testProfile, 'local-verification');
    if (report.sourceDigestAfter)
      assert.equal(report.sourceDigestBefore, report.sourceDigestAfter);
    runs.push(report);
  }
  return runs;
}
const http = await readSeries(values.http, 'HTTP');
const chrome = await readSeries(values.chrome, 'Chrome');
let unit;
if (values.unit) {
  const bytes = await readFile(values.unit);
  unit = JSON.parse(bytes);
  assert.equal(unit.scope, 'local-scenario-unit');
  assert.match(unit.sourceDigestBefore, /^[a-f0-9]{64}$/);
  assert.equal(unit.sourceDigestBefore, unit.sourceDigestAfter);
  receipts.push([
    'Unitarias',
    basename(values.unit),
    digest(bytes),
    unit.sourceDigestBefore,
  ]);
}
assert.equal(
  Boolean(values.pgtap),
  Boolean(values['sql-log']),
  'pgTAP requiere su resumen y su salida completa.',
);
const sql = await receipt(values.pgtap, 'pgTAP');
const sqlJest = await receipt(values['sql-jest'], 'Jest con pgvector');
if (sqlJest) {
  assert.equal(sqlJest.scope, 'local-pgvector-jest');
  assert.equal(sqlJest.testProfile, 'local-verification');
}
const sqlFiles = new Set();
if (sql) {
  const bytes = await readFile(values['sql-log']);
  const log = bytes.toString('utf8').replaceAll('\\', '/');
  assert.equal(sql.status, 'passed');
  const result = /Files=(\d+),\s*Tests=(\d+)/.exec(log);
  assert.ok(
    result &&
      Number(result[1]) === sql.files &&
      Number(result[2]) === sql.assertions,
  );
  for (const match of log.matchAll(
    /(supabase\/tests\/[^\s]+\.sql)\s+\.+\s+ok\s*$/gm,
  ))
    sqlFiles.add(match[1]);
  assert.equal(sqlFiles.size, sql.files);
  receipts.push([
    'Salida pgTAP',
    basename(values['sql-log']),
    digest(bytes),
    sql.runId,
  ]);
}
const caseIds = inventory.casesForSuite('full');
// Jest expands the scenario matrix's parameterized titles in its report.
// A partial run must include every member to establish the matrix check.
const variants = new Map([
  [
    '%s expiry aborts providers and prevents publication',
    ['deadline', 'lease', 'database'],
  ],
  [
    'audit observation %s has only safe context',
    ['200', '401', '403', '404', '422', '503'],
  ],
  [
    'RF009 conserva diagnóstico %s desde Docker real',
    ['SYNTAX_ERROR', 'RUNTIME_ERROR', 'FAILED_TEST', 'TIMEOUT', 'UNKNOWN'],
  ],
  [
    'RF011 persiste %s desde ejecutor real sin completar',
    ['SYNTAX_ERROR', 'RUNTIME_ERROR', 'TIMEOUT', 'UNKNOWN'],
  ],
  [
    'provider boundary %s releases the same hint level',
    [
      'invalid-output',
      'fake-reference',
      'diagnosis-contradiction',
      'review-unavailable',
      'ambiguous',
    ],
  ],
  [
    'rejects invalid content or size before publishing ($name)',
    ['image.txt', 'fake.pdf', 'document.exe', 'large.txt'],
  ],
]);
function outcome(states) {
  if (states.some((state) => state === 'failed')) return 'F';
  if (states.length && states.every((state) => state === 'passed')) return '✓';
  return '·';
}
function observeRun(check, run) {
  if (
    check.level === 'http' ||
    check.level === 'unit' ||
    (check.level === 'sql' && !check.path.endsWith('.sql'))
  ) {
    const suite = (run?.cases ?? []).filter(
      (row) => (row.suite ?? row.file) === check.path,
    );
    const title = check.selector.replace(/^(?:it|test)\(['"]/, '');
    const titles = variants
      .get(title)
      ?.map((value) => title.replace(/%s|\$name/, value)) ?? [title];
    const states = titles.flatMap((name) => {
      const matches = suite.filter((row) => row.name.includes(name));
      return matches.length ? matches.map((row) => row.status) : [undefined];
    });
    return outcome(states);
  }
  if (check.level === 'e2e') {
    const tests = run?.tests ?? [];
    const ids =
      check.caseIds ??
      caseIds.filter((id) => check.selector.split(/[^a-z0-9-]+/i).includes(id));
    return outcome(
      ids.map((id) => {
        const matches = tests.filter(
          (row) => row.spec === check.path && row.id === id,
        );
        return matches.length === 1 ? matches[0].state : undefined;
      }),
    );
  }
  return sqlFiles.has(check.path) ? '✓' : '·';
}
function observe(check) {
  if (
    check.level === 'unit' &&
    [
      'apps/api/src/practice/vercel-runner.service.spec.ts',
      'tests/runner/remote-driver.test.cjs',
      'tests/runner/vercel-transport.test.cjs',
    ].includes(check.path)
  )
    return 'Ext';
  if (check.level === 'sql') return observeRun(check, sqlJest);
  const runs =
    check.level === 'http' ? http : check.level === 'e2e' ? chrome : [unit];
  if (!runs.length) return '·';
  return runs.map((run) => observeRun(check, run)).join('→');
}
const levels = ['http', 'e2e', 'sql', 'unit'];
const httpCheck = (suite, selector) => ({
  level: 'http',
  path: `tests/integration/${suite}.test.cjs`,
  selector,
});
const attemptRead = httpCheck(
  'zzzzz-submissions',
  'RLS y API impiden leer, copiar y alterar intento ajeno',
);
const retainedMaterial = httpCheck(
  'zzzzzz-materials',
  'HU-020 E4 y HU-025 E4 · archivo rechazado y denegación de lectura',
);
const strengthened = new Map([
  [
    'ALZ-HU-001-E4',
    httpCheck(
      'foundation',
      'revokes access when the current profile becomes DISABLED despite its existing JWT',
    ),
  ],
  [
    'ALZ-HU-005-E3',
    httpCheck(
      'zzz-academic-adversarial',
      'HU-005 E3 · el profesor no asignado y el estudiante',
    ),
  ],
  [
    'ALZ-HU-006-E2',
    httpCheck('zzzzzz-materials', 'HU-006 E2 · un archivo válido sin título'),
  ],
  [
    'ALZ-HU-007-E4',
    { level: 'e2e', path: 'tests/e2e/academic.cy.ts', caseIds: ['IMP02-02'] },
  ],
  ['ALZ-HU-011-E2', attemptRead],
  ['ALZ-HU-011-E3', attemptRead],
  [
    'ALZ-HU-020-E1',
    httpCheck(
      'identity',
      'HU-020 E1 · crear, editar y archivar deja tres eventos',
    ),
  ],
  ['ALZ-HU-020-E4', retainedMaterial],
  [
    'ALZ-HU-021-E2',
    httpCheck('identity', 'HU-021 E2 · un rol fuera del catálogo'),
  ],
  [
    'ALZ-HU-025-E1',
    { level: 'sql', path: 'supabase/tests/008_materials.test.sql' },
  ],
  ['ALZ-HU-025-E4', retainedMaterial],
]);
const lines = [
  '# Evidencia de los 108 escenarios en local',
  '',
  'Cada marca corresponde a una comprobación vinculada al escenario en la matriz IMP-07. HTTP y las unitarias exigen que coincidan el archivo y el nombre de la aserción. Chrome exige el identificador del caso y su archivo. En SQL se verifica el archivo pgTAP que contiene la aserción o el archivo y el selector del caso Jest ejecutado contra pgvector real. Los ensayos del ejecutor y de Azure tienen sus propios comprobantes.',
  '',
  '✓ indica aprobación observada. F indica fallo observado. El punto indica falta de coincidencia en un recibo. Ext identifica las pruebas de adaptadores de despliegue de la matriz histórica. El guion indica que la matriz carece de una comprobación de ese tipo. Los espacios separan comprobaciones de la matriz. Cuando hay varias corridas de una superficie, las flechas muestran, en el orden de los recibos al pie, qué ocurrió con la misma comprobación en cada corrida.',
  '',
  'La última columna identifica la ejecución del caso reforzado de diciembre. El anexo funcional describe sus aserciones, incluida la comprobación adicional del registro seguro de la cuenta deshabilitada.',
  '',
  '| Escenario | HTTP | Chrome | SQL | Unitarias | Caso reforzado |',
  '| --- | --- | --- | --- | --- | --- |',
];
let observed = 0;
let withFailure = 0;
let withLatestFailure = 0;
let missingLocalChecks = 0;
let localChecks = 0;
const scenarios = matrix.entries.filter((entry) => entry.kind === 'scenario');
assert.equal(scenarios.length, 108);
for (const entry of scenarios) {
  const columns = levels.map(
    (level) =>
      entry.checks
        .filter((check) => check.level === level)
        .map(observe)
        .join(' ') || '—',
  );
  const extra = strengthened.get(entry.id);
  columns.push(extra ? observe(extra) : '—');
  if (columns.some((column) => column.includes('✓'))) observed++;
  if (columns.some((column) => column.includes('F'))) withFailure++;
  const local = columns
    .flatMap((column) => column.split(' '))
    .filter((check) => check !== 'Ext' && check !== '—');
  const lastResults = local.map((check) =>
    check
      .split('→')
      .filter((s) => s === '✓' || s === 'F')
      .at(-1),
  );
  localChecks += lastResults.length;
  missingLocalChecks += lastResults.filter(
    (state) => state === undefined,
  ).length;
  if (lastResults.includes('F')) withLatestFailure++;
  lines.push(`| ${entry.id} | ${columns.join(' | ')} |`);
}
lines.push(
  '',
  `${observed} de los 108 escenarios tienen al menos una comprobación aprobada en estos recibos. ${withFailure} registraron algún fallo. En ${withLatestFailure} escenarios la observación más reciente disponible de al menos una comprobación sigue siendo un fallo. De ${localChecks} referencias a comprobaciones del perfil local, ${missingLocalChecks} carecen de un resultado en los recibos seleccionados. Un mismo caso puede servir a más de un escenario.`,
  '',
  '## Recibos utilizados',
  '',
  '| Superficie | Archivo | SHA-256 | Huella de fuentes, SQL o corrida |',
  '| --- | --- | --- | --- |',
);
for (const row of receipts) lines.push('| ' + row.join(' | ') + ' |');
lines.push(
  '',
  '[Aserciones reforzadas y recorridos](cierre-local-verificacion-funcional.md) · [Matriz de origen](IMP-07-coverage-matrix.json) · [Acta de la entrega](entrega-local-2026-12-02.md).',
  '',
);
const markdown = await format(lines.join('\n'), { parser: 'markdown' });
if (values.output) await writeFile(values.output, markdown);
else process.stdout.write(markdown);
