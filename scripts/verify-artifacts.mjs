import { readdir, readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  developmentTarget,
  testTarget,
  testWorkspaceDirectory,
  localVerificationTarget,
  localVerificationWorkspaceDirectory,
  localDemoTarget,
  localDemoWorkspaceDirectory,
  localReproductionTarget,
  localReproductionWorkspaceDirectory,
  assertRuntimeTarget,
} from './local-target.mjs';

const root = fileURLToPath(new URL('../', import.meta.url));
const isolated = process.env.ALUNZA_E2E_BUILD === '1';
const verification = process.env.ALUNZA_LOCAL_VERIFICATION_BUILD === '1';
const args = process.argv.slice(2);
const reproduction =
  args.length === 2 && args[0] === '--profile' && args[1] === 'reproduction';
if (args.length && !reproduction)
  throw new Error('Perfil de comprobación de artefactos desconocido.');
const demo = process.env.ALUNZA_LOCAL_DEMO_BUILD === '1' || reproduction;
if (demo && (isolated || verification))
  throw new Error('El build DEMO no admite otro perfil de artefactos.');
if (
  verification &&
  (!isolated || process.env.ALUNZA_TEST_PROFILE !== 'local-verification')
)
  throw new Error(
    'El build de verificación requiere su perfil local explícito.',
  );
const stateRoot = demo
  ? join(
      root,
      reproduction
        ? localReproductionWorkspaceDirectory
        : localDemoWorkspaceDirectory,
    )
  : verification
    ? join(root, localVerificationWorkspaceDirectory)
    : isolated
      ? join(root, testWorkspaceDirectory)
      : root;
const buildDirectory = join(
  root,
  'apps/web',
  demo
    ? '.next-local-demo'
    : verification
      ? '.next-local-verification'
      : isolated
        ? '.next-e2e'
        : '.next',
);
const privateState = JSON.parse(
  await readFile(join(stateRoot, '.local/runtime.json'), 'utf8'),
);
assertRuntimeTarget(
  privateState,
  demo
    ? reproduction
      ? localReproductionTarget
      : localDemoTarget
    : verification
      ? localVerificationTarget
      : isolated
        ? testTarget
        : developmentTarget,
);
const signingKeys = JSON.parse(
  await readFile(join(stateRoot, 'supabase/signing_keys.json'), 'utf8'),
);
const secrets = [
  privateState.applicationPassword,
  privateState.fixturePassword,
  privateState.authAdminKey,
  privateState.migrationUrl,
  ...signingKeys.map((key) => key.d),
].filter((value) => typeof value === 'string' && value.length > 15);
if (secrets.length < 5)
  throw new Error('Falta estado local para comprobar los secretos reales.');
// Private test canaries belong only to the Node acceptance fixtures.
secrets.push(
  'hidden-sentinel-e2e',
  'IMP02_PRIVATE_EXPECTATION_DO_NOT_EXPOSE',
  'hidden-run-sentinel',
);
if (process.env.ALUNZA_ARTIFACT_CANARIES) {
  const canaries = JSON.parse(process.env.ALUNZA_ARTIFACT_CANARIES);
  if (
    !Array.isArray(canaries) ||
    canaries.length !== 2 ||
    canaries.some(
      (value) =>
        typeof value !== 'string' ||
        !/^alunza-canary-[a-z]+-[a-f0-9]{48}$/.test(value),
    )
  )
    throw new Error('Configuración de canarios de artefactos inválida.');
  secrets.push(...canaries);
}

let checked = 0;
async function scan(directory, onlyHtml = false) {
  for (const entry of await readdir(directory, { withFileTypes: true })) {
    const path = join(directory, entry.name);
    if (entry.isDirectory()) await scan(path, onlyHtml);
    else if (!onlyHtml || entry.name.endsWith('.html')) {
      const content = await readFile(path, 'utf8');
      if (secrets.some((secret) => content.includes(secret)))
        throw new Error('Se detectó un secreto local en un artefacto público.');
      checked += 1;
    }
  }
}
await scan(join(buildDirectory, 'static'));
await scan(join(buildDirectory, 'server/app'), true);
if (checked === 0)
  throw new Error('No hay artefactos públicos para comprobar.');
console.log(
  `Artefactos públicos comprobados: ${checked}; sin credenciales privadas locales ni clave de firma.`,
);
