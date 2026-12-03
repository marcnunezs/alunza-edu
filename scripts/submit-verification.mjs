import assert from 'node:assert/strict';
import { mkdtemp, readFile, realpath, rm } from 'node:fs/promises';
import { dirname, join, resolve } from 'node:path';
import { apiEnvironment, root, run } from './local.mjs';
import { submitVerificationTarget as target } from './local-target.mjs';
import {
  buildApi,
  nodeService,
  report,
  withTestEnvironment,
} from './test-environment.mjs';
import { buildRecoveryWeb } from './local-recovery-runtime.mjs';
import { seedAcademic } from './academic-fixture.mjs';
import { readCoverageCandidate } from './quality-coverage.mjs';

const specDirectory = 'tests/e2e/submit-persistence';
const args = process.argv.slice(2);
assert.ok(
  !args.length || (args.length === 1 && args[0] === '--admission'),
  'Opción de verificación SUBMIT desconocida.',
);
const suite = args.length ? 'admission' : 'persistence';
const reportName = 'submit-' + suite;
await withTestEnvironment(
  async ({ ctx, state }) => {
    const scratch = await mkdtemp(join(ctx.projectDir, 'run-'));
    const counterPath = join(scratch, 'provider-calls');
    const api = nodeService([join(root, specDirectory, 'api.mjs')], {
      ...apiEnvironment(ctx, state),
      APP_ORIGIN: ctx.webUrl,
      ALLOWED_ORIGINS: ctx.webUrl,
      INVITATION_CALLBACK_URL: ctx.webUrl + '/acceso/invitacion',
      INVITATION_WORKER_ENABLED: 'false',
      MATERIALS_WORKER_ENABLED: 'false',
      ALUNZA_SUBMIT_COUNTER_PATH: counterPath,
      ALUNZA_SUBMIT_SUITE: suite,
    });
    let web;
    try {
      const before = await readCoverageCandidate();
      await seedAcademic(state);
      await buildApi();
      web = await buildRecoveryWeb(scratch, ctx, state);
      await api.start(ctx.apiUrl + '/health/ready');
      await web.start(ctx.webUrl);
      console.log(
        suite === 'admission'
          ? 'Comprobando cierre antes y después de la admisión y rechazo de entrada inválida en Chrome…'
          : 'Ejecutando el fallo de persistencia y su recuperación en Chrome…',
      );
      const child = await run(
        process.execPath,
        [join(root, specDirectory, 'browser.mjs')],
        {
          allowFailure: true,
          env: {
            ALUNZA_SUBMIT_COUNTER_PATH: counterPath,
            ALUNZA_SUBMIT_SUITE: suite,
            CYPRESS_CRASH_REPORTS: '0',
          },
        },
      );
      const result = JSON.parse(
        await readFile(join(scratch, 'result.json'), 'utf8'),
      );
      const observationLines = await readFile(
        join(scratch, 'observations.jsonl'),
        'utf8',
      ).catch((error) => {
        if (error.code === 'ENOENT' && result.status !== 'passed') return '';
        throw error;
      });
      const observations = observationLines
        .trim()
        .split('\n')
        .filter(Boolean)
        .map((line) => JSON.parse(line));
      const after = await readCoverageCandidate();
      assert.deepEqual(
        after,
        before,
        'Las fuentes cambiaron durante la verificación.',
      );
      await report(
        reportName,
        {
          ...result,
          projectId: ctx.projectId,
          environment: 'LAB TEST',
          provider: 'TEST',
          sourceCommit: before.commit,
          sourceDigest: before.sourceDigest,
          observations,
        },
        'imp-07',
      );
      assert.ok(
        child.code === 0 && result.status === 'passed',
        `Chrome no aprobó todos los casos. Consulta .local/reports/imp-07/${reportName}.json.`,
      );
    } finally {
      try {
        await Promise.all([api.stop(), web?.stop()]);
      } finally {
        assert.equal(dirname(await realpath(scratch)), resolve(ctx.projectDir));
        await rm(scratch, { recursive: true, force: true, maxRetries: 4 });
      }
    }
  },
  [target.webPort],
  { submitVerification: true },
);
