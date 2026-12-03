import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';

if (process.argv.length !== 2)
  throw new Error('local:verify no acepta destinos ni argumentos adicionales.');
if (!process.env.npm_execpath)
  throw new Error(
    'Ejecute npm run local:verify desde la raíz del repositorio.',
  );
const root = fileURLToPath(new URL('../', import.meta.url));
const child = spawn(process.execPath, ['scripts/e2e.mjs', '--local-roles'], {
  cwd: root,
  env: { ...process.env, ALUNZA_TEST_PROFILE: 'local-verification' },
  stdio: 'inherit',
  windowsHide: true,
});
child.once('error', () => {
  process.exitCode = 1;
});
child.once('exit', (code) => {
  process.exitCode = code ?? 1;
});
