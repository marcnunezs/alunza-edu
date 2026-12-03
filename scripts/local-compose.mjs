import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { validatePublicEnvironment } from '../apps/web/config/public-environment.mjs';
import {
  localSocketPath,
  resolveDockerEndpoint,
} from '../infra/runner/docker-engine.mjs';
import {
  assertLocalTarget,
  assertRuntimeTarget,
  localReproductionTarget,
  localReproductionWorkspaceDirectory,
} from './local-target.mjs';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const workspace = join(root, localReproductionWorkspaceDirectory);

export async function composeReproduction(action, ctx, state, run) {
  if (!['up', 'down'].includes(action))
    throw new Error('Acción de reproducción Compose desconocida.');
  assertLocalTarget(ctx);
  if (!ctx.localReproduction || resolve(ctx.projectDir) !== workspace)
    throw new Error('Compose requiere el entorno local de reproducción.');
  assertRuntimeTarget(state, localReproductionTarget);
  const publicEnv = validatePublicEnvironment({
    NEXT_PUBLIC_API_BASE_URL: ctx.apiUrl,
    NEXT_PUBLIC_SUPABASE_URL: ctx.authUrl,
    NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY: state.publishableKey,
  });
  const endpoint = await resolveDockerEndpoint((args) => run('docker', args));
  localSocketPath(endpoint);
  await run(
    'docker',
    [
      '--host',
      endpoint,
      'compose',
      '--project-name',
      `${localReproductionTarget.projectId}-apps`,
      '--env-file',
      join(workspace, '.local/compose.env'),
      '-f',
      'infra/compose.yaml',
      '-f',
      'infra/compose.reproduction.yaml',
      ...(action === 'down'
        ? ['down']
        : [
            'up',
            '--build',
            '--pull',
            'never',
            '--wait',
            '--wait-timeout',
            '120',
          ]),
    ],
    {
      cwd: root,
      env: {
        ...publicEnv,
        ALUNZA_REPRODUCTION_IMAGE_PREFIX: ctx.projectId,
        DOCKER_CONTEXT: '',
        BUILDX_BUILDER: 'default',
        BUILDKIT_HOST: '',
      },
      label: `Compose de reproducción (${action})`,
    },
  );
}
