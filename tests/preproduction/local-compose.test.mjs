import { expect, jest, test } from '@jest/globals';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { composeReproduction } from '../../scripts/local-compose.mjs';
import {
  localReproductionTarget,
  localReproductionWorkspaceDirectory,
} from '../../scripts/local-target.mjs';

const ctx = {
  ...localReproductionTarget,
  projectDir: resolve(
    fileURLToPath(new URL('../../', import.meta.url)),
    localReproductionWorkspaceDirectory,
  ),
};
const state = {
  projectId: ctx.projectId,
  migrationUrl: `postgresql://fixture@127.0.0.1:${ctx.dbPort}/postgres`,
  authUrl: ctx.authUrl,
  publishableKey: 'sb_publishable_compose_fixture',
};

test.each([
  ['up', { ...ctx, projectDir: resolve('.') }, state],
  ['down', ctx, { ...state, projectId: 'alunza-edu-laboratorio' }],
  [
    'up',
    ctx,
    { ...state, migrationUrl: 'postgresql://fixture@remote/postgres' },
  ],
  ['up', ctx, { ...state, publishableKey: 'sb_secret_fictitious_value' }],
  ['reset', ctx, state],
])(
  'rejects a mismatched %s before invoking Docker',
  async (action, profile, runtime) => {
    const run = jest.fn();
    await expect(
      composeReproduction(action, profile, runtime, run),
    ).rejects.toThrow();
    expect(run).not.toHaveBeenCalled();
  },
);

test.each(['up', 'down'])(
  '%s targets the reproduction project and its own environment',
  async (action) => {
    const endpoint =
      process.platform === 'win32'
        ? 'npipe:////./pipe/docker_engine'
        : 'unix:///var/run/docker.sock';
    const mockEnv = jest.replaceProperty(process, 'env', {
      ...process.env,
      DOCKER_HOST: endpoint,
      DOCKER_CONTEXT: '',
      NEXT_PUBLIC_API_BASE_URL: 'https://unrelated.invalid',
    });
    try {
      const run = jest.fn();
      await composeReproduction(action, ctx, state, run);
      expect(run).toHaveBeenCalledTimes(1);
      const [command, args, options] = run.mock.calls[0];
      expect(command).toBe('docker');
      expect(args).toContain(`${localReproductionTarget.projectId}-apps`);
      expect(args).toContain(resolve(ctx.projectDir, '.local/compose.env'));
      expect(args).toContain('infra/compose.reproduction.yaml');
      expect(args).toContain(action);
      expect(options.env.NEXT_PUBLIC_API_BASE_URL).toBe(ctx.apiUrl);
      expect(options.env.NEXT_PUBLIC_SUPABASE_URL).toBe(ctx.authUrl);
    } finally {
      mockEnv.restore();
    }
  },
);
