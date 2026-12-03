// Composition root exclusive to the disposable persistence test.
import assert from 'node:assert/strict';
import appModule from '../../../apps/api/dist/app.js';
import providers from '../../help-providers.cjs';
import accounting from '../../help-fault-observer.cjs';
import {
  assertRuntimeTarget,
  submitVerificationTarget as target,
} from '../../../scripts/local-target.mjs';
import { countSubmitHelpCalls } from '../submit-persistence-fixture.mjs';

const config = appModule.loadConfig();
assertRuntimeTarget(
  {
    projectId: target.projectId,
    authUrl: config.supabaseUrl,
    migrationUrl: config.databaseUrl,
  },
  target,
);
assert.equal(config.environment, 'test');
assert.equal(config.host, '127.0.0.1');
assert.equal(config.port, target.apiPort);
assert.equal(config.jwtIssuer, target.authUrl + '/auth/v1');

const embeddings = {
  configuration: {
    id: 'materials-fixture-3d-v1',
    model: 'test-fixture-only',
    dimensions: 3,
  },
  embed(texts, signal, observer) {
    return accounting.observedCall('EMBEDDING', signal, observer, async () => {
      signal.throwIfAborted();
      return texts.map(() => [1, 0, 0]);
    });
  },
};
const factory = countSubmitHelpCalls(
  providers.testHelpFactory(embeddings, () => null),
  process.env.ALUNZA_SUBMIT_COUNTER_PATH,
);
const observed = await factory();
const app = await appModule.createApp(
  config,
  observed.embeddings,
  () => observed,
);
if (process.env.ALUNZA_SUBMIT_SUITE === 'admission') {
  const { installSubmitAdmissionBarrier } =
    await import('../submit-admission-fixture.mjs');
  const { SubmissionRepository } =
    await import('../../../apps/api/dist/practice/submission.repository.js');
  installSubmitAdmissionBarrier(
    app.get(SubmissionRepository),
    process.env.ALUNZA_SUBMIT_COUNTER_PATH,
  );
}
app.enableShutdownHooks();
await app.listen(config.port, config.host);
