import { expect, test } from '@jest/globals';
import { execFile } from 'node:child_process';
import { copyFile, mkdir, mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { promisify } from 'node:util';

const runNode = promisify(execFile);
const source = new URL('../../scripts/local-target.mjs', import.meta.url);

test('two extracted deliveries keep independent data and the same local ports', async () => {
  const workspace = await mkdtemp(join(tmpdir(), 'alunza-package-target-'));
  try {
    const copies = [];
    for (const name of ['primera', 'segunda']) {
      const directory = join(workspace, name, 'scripts');
      await mkdir(directory, { recursive: true });
      const copy = join(directory, 'local-target.mjs');
      await copyFile(source, copy);
      copies.push(pathToFileURL(copy).href);
    }
    const { stdout } = await runNode(
      process.execPath,
      [
        '--input-type=module',
        '-e',
        'for(const url of process.argv.slice(1)) console.log(JSON.stringify((await import(url)).localReproductionTarget))',
        copies[0],
        copies[0] + '?reload',
        copies[1],
      ],
      {
        env: { ...process.env, ALUNZA_REPRODUCTION_INSTANCE: 'paquete' },
        windowsHide: true,
      },
    );
    const [first, reopened, second] = stdout
      .trim()
      .split(/\r?\n/)
      .map((line) => JSON.parse(line));
    expect(reopened).toEqual(first);
    expect(first.projectId).toMatch(
      /^alunza-edu-laboratorio-pkg-[a-f0-9]{12}$/,
    );
    expect(first.projectId.length).toBeLessThanOrEqual(40);
    expect(second.projectId).not.toBe(first.projectId);
    expect(second.networkName).not.toBe(first.networkName);
    expect(second.webUrl).toBe(first.webUrl);
    expect(second.authUrl).toBe(first.authUrl);
  } finally {
    await rm(workspace, { recursive: true, force: true });
  }
});
