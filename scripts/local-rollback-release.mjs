import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import {
  cp,
  readFile,
  readdir,
  realpath,
  rm,
  writeFile,
} from 'node:fs/promises';
import { basename, dirname, join, resolve } from 'node:path';
import { tmpdir } from 'node:os';
import { run } from './local.mjs';
import { restoreCandidate } from './runner-candidate.mjs';

export const knownManifest =
  '1dbeebde3d45b67d1b7825b0cac4acb2514bb485160488cc7a3758632436f099';
export const hash = (bytes) => createHash('sha256').update(bytes).digest('hex');

export async function removePrivateBuild(directory, runId) {
  assert.match(
    runId,
    /^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/,
    'ROLLBACK_SCRATCH_OWNER',
  );
  const actual = await realpath(directory);
  assert.equal(actual, resolve(directory), 'ROLLBACK_SCRATCH_PATH');
  assert.equal(
    dirname(actual),
    await realpath(tmpdir()),
    'ROLLBACK_SCRATCH_PATH',
  );
  assert.match(
    basename(actual),
    /^alunza-rollback-[a-z0-9]{6}$/i,
    'ROLLBACK_SCRATCH_PATH',
  );
  const marker = join(actual, '.rollback-owner');
  assert.equal(await realpath(marker), marker, 'ROLLBACK_SCRATCH_OWNER');
  assert.equal(await readFile(marker, 'utf8'), runId, 'ROLLBACK_SCRATCH_OWNER');
  await rm(actual, { recursive: true, maxRetries: 5, retryDelay: 150 });
}

// Insert a single LAB regression in the private copy of the compiled API. Keep
// release/correlation headers from the real middleware and all writes unchanged.
export function faultyDetailReader(good) {
  const needle = "response.setHeader('Cache-Control', 'no-store');";
  assert.equal(good.split(needle).length, 2, 'ROLLBACK_BASE_MISMATCH');
  return good.replace(
    needle,
    needle +
      `
        if (request.method === 'GET' && /^\\/api\\/v1\\/attempts\\/[a-f0-9-]{36}$/.test(request.path)) {
            return response.status(503).json({ error: { code: 'LAB_DETAIL_UNAVAILABLE' }, requestId: request.requestId });
        }`,
  );
}

async function treeRows(directory, prefix = '') {
  const rows = [];
  for (const entry of await readdir(join(directory, prefix), {
    withFileTypes: true,
  })) {
    const name = prefix + entry.name;
    if (entry.isDirectory())
      rows.push(...(await treeRows(directory, name + '/')));
    else {
      assert.ok(entry.isFile(), 'ROLLBACK_INVALID_BUILD_ENTRY');
      rows.push([name, hash(await readFile(join(directory, name)))]);
    }
  }
  return rows.sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0));
}

export async function buildReleases(
  candidate,
  checkout,
  webEnvironment,
  phase,
  expectedManifestSha256 = knownManifest,
) {
  phase('verify-source');
  const source = await restoreCandidate(candidate, checkout, {
    expectedManifestSha256,
  });
  const manifest = JSON.parse(
    await readFile(join(candidate, 'manifest.json'), 'utf8'),
  );
  phase('install-offline');
  assert.ok(process.env.npm_execpath, 'ROLLBACK_NPM_REQUIRED');
  await run(
    process.execPath,
    [
      process.env.npm_execpath,
      'ci',
      '--offline',
      '--ignore-scripts',
      '--no-audit',
      '--no-fund',
    ],
    {
      cwd: checkout,
      label: 'ROLLBACK_NPM_OFFLINE',
    },
  );
  phase('build-api');
  const tsc = join(checkout, 'node_modules/typescript/bin/tsc');
  for (const project of [
    'packages/contracts/tsconfig.json',
    'packages/runner/tsconfig.json',
    'packages/ai/tsconfig.json',
    'apps/api/tsconfig.build.json',
  ])
    await run(process.execPath, [tsc, '-p', project], { cwd: checkout });
  phase('build-web');
  const web = join(checkout, 'apps/web');
  const next = join(checkout, 'node_modules/next/dist/bin/next');
  await run(process.execPath, [next, 'build'], {
    cwd: web,
    env: webEnvironment,
  });
  const webDist = join(web, '.next-local-demo');
  const buildId = (await readFile(join(webDist, 'BUILD_ID'), 'utf8')).trim();
  assert.match(buildId, /^[\w-]+$/);
  const good = join(checkout, 'apps/api/dist'),
    bad = join(checkout, 'apps/api/dist-lab-fault');
  await cp(good, bad, { recursive: true, errorOnExist: true, force: false });
  await writeFile(
    join(bad, 'app.js'),
    faultyDetailReader(await readFile(join(good, 'app.js'), 'utf8')),
  );
  const goodRows = await treeRows(good),
    badRows = await treeRows(bad);
  assert.deepEqual(
    badRows.filter(([name]) => name !== 'app.js'),
    goodRows.filter(([name]) => name !== 'app.js'),
  );
  const goodDigest = hash(JSON.stringify(goodRows)),
    badDigest = hash(JSON.stringify(badRows));
  assert.notEqual(goodDigest, badDigest);
  return {
    good,
    bad,
    web,
    next,
    webDist,
    manifest,
    receipt: {
      sourceManifestSha256: source.manifestSha256,
      sourceDigest: source.sourceDigest,
      baseCommit: manifest.git.baseCommit,
      lockfileSha256: manifest.lockfile.sha256,
      goodDigest,
      badDigest,
      buildId,
      apiDigestMethod:
        'SHA-256 over sorted [relative dist file,SHA-256] pairs; release header uses first 40 hex',
      changedBuildFile: 'app.js',
      goodFileSha256: goodRows.find(([name]) => name === 'app.js')[1],
      badFileSha256: badRows.find(([name]) => name === 'app.js')[1],
    },
  };
}
