import { expect, jest, test } from '@jest/globals';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import {
  countSubmitHelpCalls,
  createSubmitPersistenceHarness,
  publicSubmitFacts,
  readSubmitHelpCalls,
} from '../e2e/submit-persistence-fixture.mjs';
import {
  localDemoTarget,
  submitVerificationTarget,
} from '../../scripts/local-target.mjs';

test('counts all three TEST provider methods at entry, including failed calls, without retaining arguments', async () => {
  const scratch = await mkdtemp(join(tmpdir(), 'alunza-submit-count-'));
  const counter = join(scratch, 'calls');
  const adapters = {
    embeddings: { embed: jest.fn(async () => [[1]]) },
    generation: {
      generate: jest.fn(async () => {
        throw new Error('controlled');
      }),
    },
    verification: { verify: jest.fn(async () => 'ok') },
  };
  try {
    await expect(readSubmitHelpCalls(counter)).rejects.toThrow();
    const factory = countSubmitHelpCalls(async () => adapters, counter);
    expect(await readSubmitHelpCalls(counter)).toEqual({
      embedding: 0,
      generation: 0,
      review: 0,
    });
    const p = await factory();
    await expect(p.embeddings.embed(['fixture content'])).resolves.toEqual([
      [1],
    ]);
    await expect(p.generation.generate('fixture content')).rejects.toThrow(
      'controlled',
    );
    await expect(p.verification.verify('fixture content')).resolves.toBe('ok');
    expect(await readSubmitHelpCalls(counter)).toEqual({
      embedding: 1,
      generation: 1,
      review: 1,
    });
    expect(adapters.generation.generate).toHaveBeenCalledWith(
      'fixture content',
    );
    expect(await readFile(counter, 'utf8')).toBe(
      'READY\nembedding\ngeneration\nreview\n',
    );
    expect(() => countSubmitHelpCalls(() => adapters, counter)).toThrow();
    expect(
      JSON.stringify(
        publicSubmitFacts({
          operationKey: 'private',
          code: 'fixture content',
          providerCalls: {
            embedding: 1,
            generation: 1,
            review: 1,
            private: 'fixture content',
          },
        }),
      ),
    ).not.toMatch(/fixture content|operationKey|private"/);
  } finally {
    await rm(scratch, { recursive: true, force: true });
  }
});

test.each([
  [localDemoTarget.projectId, localDemoTarget.authUrl, 18422],
  [submitVerificationTarget.projectId, submitVerificationTarget.authUrl, 18422],
  [submitVerificationTarget.projectId, localDemoTarget.authUrl, 21422],
])(
  'rejects crossed or demo targets before inspection, connections or mutations',
  async (projectId, authUrl, port) => {
    await expect(
      createSubmitPersistenceHarness({
        projectId,
        authUrl,
        migrationUrl: `postgresql://127.0.0.1:${port}/postgres`,
      }),
    ).rejects.toThrow('El estado no corresponde');
  },
);
