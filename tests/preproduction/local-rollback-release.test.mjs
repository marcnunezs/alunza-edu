import { randomUUID } from 'node:crypto';
import { access, mkdtemp, realpath, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import {
  faultyDetailReader,
  removePrivateBuild,
} from '../../scripts/local-rollback-release.mjs';

test('only a single known compiled middleware insertion is allowed', () => {
  const anchor = "response.setHeader('Cache-Control', 'no-store');";
  for (const text of ['', anchor + anchor])
    expect(() => faultyDetailReader(text)).toThrow('ROLLBACK_BASE_MISMATCH');
  const changed = faultyDetailReader(anchor);
  expect(changed).toContain(anchor);
  expect(changed).toContain('LAB_DETAIL_UNAVAILABLE');
});

test('only the private temporary build can be retired by its recorded owner', async () => {
  const runId = randomUUID();
  const parent = await realpath(tmpdir());
  const directory = await mkdtemp(join(parent, 'alunza-rollback-'));
  await writeFile(join(directory, '.rollback-owner'), runId, { flag: 'wx' });
  try {
    await expect(removePrivateBuild(parent, runId)).rejects.toThrow(
      'ROLLBACK_SCRATCH_PATH',
    );
    await expect(removePrivateBuild(directory, randomUUID())).rejects.toThrow(
      'ROLLBACK_SCRATCH_OWNER',
    );
    await expect(access(directory)).resolves.toBeUndefined();
  } finally {
    await removePrivateBuild(directory, runId);
  }
  await expect(access(directory)).rejects.toMatchObject({ code: 'ENOENT' });
});

test('the private defect targets only the GET attempt-detail contract', () => {
  const source = faultyDetailReader(
    "response.setHeader('Cache-Control', 'no-store');",
  );
  const pattern = source.match(/&& (\/.+?\/)\.test\(request.path\)/)[1];
  const match = new RegExp(pattern.slice(1, -1).replaceAll('\\/', '/'));
  expect(source).toContain("request.method === 'GET'");
  expect(match.test('/api/v1/attempts/' + randomUUID())).toBe(true);
  for (const path of [
    '/health/ready',
    '/api/v1/attempts',
    '/api/v1/attempts/' + randomUUID() + '/feedback-requests',
  ])
    expect(match.test(path)).toBe(false);
});
