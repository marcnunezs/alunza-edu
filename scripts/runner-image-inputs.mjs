import { createHash } from 'node:crypto';
import { readFile, readdir } from 'node:fs/promises';
import { join, relative, sep } from 'node:path';
import { fileURLToPath } from 'node:url';

export const imageInputLabel = 'org.alunza.runner.input-sha256';
export const capsuleFiles = [
  'Dockerfile',
  'bridge.cjs',
  'watchdog-observation.cjs',
  'worker.cjs',
  'worker-identity.cjs',
  'os-probe.cjs',
];
export const capsulePackages = [
  'quickjs-emscripten-core',
  '@jitl/quickjs-wasmfile-release-sync',
  '@jitl/quickjs-ffi-types',
];
const root = fileURLToPath(new URL('../', import.meta.url));

export async function capsuleInputDigest(
  source = join(root, 'infra/runner'),
  modules = join(root, 'node_modules'),
) {
  const inputs = capsuleFiles.map((name) => [name, join(source, name)]);
  for (const name of capsulePackages) {
    const directory = join(modules, name);
    for (const entry of await readdir(directory, {
      recursive: true,
      withFileTypes: true,
    })) {
      if (entry.isDirectory()) continue;
      if (!entry.isFile())
        throw new Error('Unexpected file type in capsule package');
      const path = join(entry.parentPath, entry.name);
      inputs.push([
        'node_modules/' + relative(modules, path).split(sep).join('/'),
        path,
      ]);
    }
  }
  const hashes = await Promise.all(
    inputs.map(async ([name, path]) => [
      name,
      createHash('sha256')
        .update(await readFile(path))
        .digest('hex'),
    ]),
  );
  hashes.sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0));
  return createHash('sha256').update(JSON.stringify(hashes)).digest('hex');
}

export async function verifyCapsuleInputs(image, docker) {
  const expected = await capsuleInputDigest();
  const result = await docker([
    'image',
    'inspect',
    '--format',
    `{{index .Config.Labels "${imageInputLabel}"}}`,
    image,
  ]);
  if (result.code !== 0 || result.stdout.trim() !== expected)
    throw new Error('CAPSULE_BUILD_INPUTS_MISMATCH');
  return expected;
}
