import { execFileSync, spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { describe, expect, test } from '@jest/globals';
import {
  localDemoTarget,
  localVerificationTarget,
  assertRuntimeTarget,
} from '../../scripts/local-target.mjs';
import laboratory from '../laboratory-test-state.cjs';

const root = fileURLToPath(new URL('../../', import.meta.url));
const inspect = `
  const { testContext, buildTestConfig, publicTestEnvironment } = await import('./scripts/test-environment.mjs');
  const { assertIntegrationTestState } = await import('./tests/laboratory-test-state.cjs');
  const { readFile } = await import('node:fs/promises');
  const config = buildTestConfig(await readFile('supabase/config.toml','utf8'));
  const publicEnvironment = publicTestEnvironment({authUrl:testContext.authUrl,publishableKey:'public-fixture'});
  const projects = ['alunza-edu-laboratorio-test','alunza-edu-laboratorio-verification','alunza-edu-laboratorio-demo','alunza-edu-laboratorio-physical-test'];
  const allowedProjects = projects.filter(projectId => {
    try {
      assertIntegrationTestState({projectId,authUrl:testContext.authUrl,migrationUrl:'postgresql://postgres@127.0.0.1:18422/postgres'});
      return true;
    } catch {
      return false;
    }
  });
  console.log(JSON.stringify({projectId:testContext.projectId,projectDir:testContext.projectDir,config,publicEnvironment,allowedProjects}));
`;
const environment = (profile) => ({
  ...process.env,
  ALUNZA_TEST_PROFILE: profile,
});

describe('explicit isolated local verification', () => {
  test('selects its own Docker identity, state and build without touching historical TEST', () => {
    const result = JSON.parse(
      execFileSync(process.execPath, ['--input-type=module', '-e', inspect], {
        cwd: root,
        env: environment('local-verification'),
        encoding: 'utf8',
        windowsHide: true,
      }),
    );
    expect(result.projectId).toBe('alunza-edu-laboratorio-verification');
    expect(result.allowedProjects).toEqual([result.projectId]);
    expect(result.projectDir.replaceAll('\\', '/')).toMatch(
      /\/\.local\/lab-verification-workspace$/,
    );
    expect(result.config).toContain(
      'project_id = "alunza-edu-laboratorio-verification"',
    );
    expect(result.config).not.toContain(
      'project_id = "alunza-edu-laboratorio-test"',
    );
    expect(result.publicEnvironment.ALUNZA_LOCAL_VERIFICATION_BUILD).toBe('1');
    expect(result.publicEnvironment.ALUNZA_E2E_BUILD).toBe('1');
  });
  test('keeps the historical profile unchanged when no explicit selection is made', () => {
    const result = JSON.parse(
      execFileSync(process.execPath, ['--input-type=module', '-e', inspect], {
        cwd: root,
        env: environment(''),
        encoding: 'utf8',
        windowsHide: true,
      }),
    );
    expect(result.projectId).toBe('alunza-edu-laboratorio-test');
    expect(result.allowedProjects).toEqual([result.projectId]);
    expect(
      result.publicEnvironment.ALUNZA_LOCAL_VERIFICATION_BUILD,
    ).toBeUndefined();
  });
  test.each(['demo', 'local-demo', 'production', 'typo'])(
    'rejects %s before any reset or connection',
    (profile) => {
      const result = spawnSync(
        process.execPath,
        ['--input-type=module', '-e', inspect],
        {
          cwd: root,
          env: environment(profile),
          encoding: 'utf8',
          windowsHide: true,
        },
      );
      expect(result.status).not.toBe(0);
      expect(result.stderr).toContain('Perfil de pruebas local no admitido');
    },
  );
  test('never accepts copied demo runtime as the verification destination', () => {
    const state = {
      projectId: localVerificationTarget.projectId,
      authUrl: localVerificationTarget.authUrl,
      migrationUrl: 'postgresql://postgres:fixture@127.0.0.1:18422/postgres',
    };
    expect(() =>
      assertRuntimeTarget(state, localVerificationTarget),
    ).not.toThrow();
    expect(() => laboratory.assertLaboratoryTestState(state)).not.toThrow();
    expect(() =>
      assertRuntimeTarget(
        { ...state, projectId: localDemoTarget.projectId },
        localVerificationTarget,
      ),
    ).toThrow();
    expect(() =>
      laboratory.assertLaboratoryTestState({
        ...state,
        migrationUrl: 'postgresql://postgres:fixture@127.0.0.1:17422/postgres',
      }),
    ).toThrow();
  });
});
