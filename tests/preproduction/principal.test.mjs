import { expect, test } from '@jest/globals';
import { readFileSync } from 'node:fs';
import { principalCommand } from '../../scripts/principal.mjs';
import { principalPromptPlan } from '../../scripts/principal-ai.mjs';
import { localAiPlan } from '../../scripts/local-ai-plan.mjs';

const { scripts } = JSON.parse(
  readFileSync(new URL('../../package.json', import.meta.url), 'utf8'),
);

test.each([
  ['prepare', 'local:prepare'],
  ['start', 'local:start'],
  ['status', 'local:status'],
  ['stop', 'local:stop'],
  ['recover', 'local:recover'],
  ['credentials', 'local:demo:credentials'],
  ['check', 'local:check'],
])(
  '%s defaults to the copy-owned workspace through either npm entry',
  (action, alias) => {
    expect(scripts.principal).toBe('node scripts/principal.mjs');
    expect(scripts[alias]).toBe(`${scripts.principal} ${action}`);
    const plan = principalCommand([action], alias, 'win32');
    expect(plan).toEqual(principalCommand([action], 'principal', 'win32'));
    expect(plan.environment).toEqual({
      ALUNZA_REPRODUCTION_INSTANCE: 'paquete',
      ALUNZA_DESKTOP_ENVELOPE: '1',
    });
    expect(plan.args).toEqual(
      action === 'check'
        ? ['--profile', 'reproduction']
        : [action, '--profile', 'reproduction'],
    );
    expect(plan.script).toBe(
      action === 'check' ? 'local-demo-check.mjs' : 'local-workspace.mjs',
    );
  },
);

test('read and artifacts remain scoped to the copy on every platform', () => {
  expect(principalCommand(['read'], 'principal', 'linux')).toEqual({
    script: 'local-demo-check.mjs',
    args: ['--profile', 'reproduction', '--read-only'],
    environment: { ALUNZA_REPRODUCTION_INSTANCE: 'paquete' },
  });
  expect(
    principalCommand(['check', '--read-only'], 'local:check', 'linux'),
  ).toEqual(principalCommand(['read'], 'principal', 'linux'));
  expect(principalCommand(['artifacts'], 'principal').args).toEqual([
    '--profile',
    'reproduction',
  ]);
  expect(principalCommand(['artifacts'], 'principal').script).toBe(
    'verify-artifacts.mjs',
  );
});

test('AI commands keep the main installation and pass operator options only to enable', () => {
  const args = [
    '--public-env',
    'descriptor.json',
    '--credentials',
    'private.json',
  ];
  expect(principalCommand(['ai-enable', ...args], 'principal').args).toEqual([
    'ai-enable',
    '--profile',
    'reproduction',
    ...args,
  ]);
  for (const [action, step] of [
    ['ai-index', 'index'],
    ['ai-check', 'check'],
  ]) {
    expect(principalCommand([action], 'principal')).toMatchObject({
      script: 'principal-ai-check.mjs',
      args: [step],
      environment: { ALUNZA_REPRODUCTION_INSTANCE: 'paquete' },
    });
    expect(() =>
      principalCommand([action, '--credentials'], 'principal'),
    ).toThrow();
  }
});

test('explicit local profiles keep the controller contract and its existing instance', () => {
  expect(
    principalCommand(['start', '--profile', 'verification'], 'local:start'),
  ).toEqual({
    script: 'local-workspace.mjs',
    args: ['start', '--profile', 'verification'],
    environment: {},
  });
  expect(
    principalCommand(
      ['check', '--profile', 'reproduction', '--read-only'],
      'local:check',
    ),
  ).toEqual({
    script: 'local-demo-check.mjs',
    args: ['--profile', 'reproduction', '--read-only'],
    environment: {},
  });
  expect(() =>
    principalCommand(['stop', '--profile', 'demo'], 'principal'),
  ).toThrow();
  expect(() => principalCommand(['read', '--unused'], 'principal')).toThrow();
  expect(() => principalCommand(['toString'], 'principal')).toThrow();
});

test('the parallel package preserves its TEST target and rejects Azure before loading a grant', () => {
  const previous = process.env.ALUNZA_REPRODUCTION_INSTANCE;
  try {
    process.env.ALUNZA_REPRODUCTION_INSTANCE = 'paquete-paralelo';
    expect(
      principalCommand(['demo-tablero', '--read-only'], 'principal'),
    ).toMatchObject({
      script: 'demo-classroom-history.mjs',
      args: ['--profile', 'reproduction', '--read-only'],
      environment: { ALUNZA_REPRODUCTION_INSTANCE: 'paquete-paralelo' },
    });
    expect(() => principalCommand(['ai-enable'], 'principal')).toThrow(/3360/);
  } finally {
    if (previous === undefined) delete process.env.ALUNZA_REPRODUCTION_INSTANCE;
    else process.env.ALUNZA_REPRODUCTION_INSTANCE = previous;
  }
});

test('prompt maintenance checks by default and only accepts the explicit local update option', () => {
  expect(principalCommand(['ai-prompts'], 'principal')).toMatchObject({
    script: 'principal-ai.mjs',
    args: [],
  });
  expect(principalCommand(['ai-prompts', '--apply'], 'principal').args).toEqual(
    ['--apply'],
  );
  expect(() =>
    principalCommand(
      ['ai-prompts', '--credentials', 'other.json'],
      'principal',
    ),
  ).toThrow();
});

test('only intact v3, v4, v5 or current v6 profile pairs are accepted', () => {
  const provider = {
    AI_AZURE_BASE_URL: 'https://fictional.openai.azure.com/openai/v1/',
    AI_AUTH_MODE: 'api-key',
    AI_EMBEDDING_DEPLOYMENT: 'emb',
    AI_GENERATION_DEPLOYMENT: 'chat',
    AI_VERIFICATION_DEPLOYMENT: 'chat',
    AI_EMBEDDING_MODEL: 'text-embedding-3-small',
    AI_EMBEDDING_DIMENSIONS: '1536',
    AI_CONFIGURATION_ID: 'fixture-embedding',
    AI_GENERATION_MODEL: 'gpt-4.1-mini-2025-04-14',
    AI_VERIFICATION_MODEL: 'gpt-4.1-mini-2025-04-14',
    AI_GENERATION_CONFIGURATION_ID: 'fixture-chat',
    AI_GENERATION_TOKENIZER: 'o200k_base',
  };
  const { profiles } = localAiPlan({
    provider,
    rates: {
      checkedAt: '2026-12-02T00:00:00Z',
      microUsdPerMillion: {
        embedding: '20000',
        input: '400000',
        output: '1600000',
      },
    },
    fingerprint: null,
    authorization: null,
    latency: false,
  });
  const plan = (value) =>
    principalPromptPlan(provider, value, profiles.EMBEDDING.fingerprint);
  expect(plan(profiles).current).toBe(true);
  // Captured from each deployed serializer with the same public test descriptor.
  const historical = [
    [
      '2886c07f948ca62face252e3dbb4bd8fec412f70a963bae52a00e45175d40f74',
      'fd405c21160ccf328db7ee1c8fd5da45eaa4979324673636314631ab72808fdf',
    ],
    [
      '11be5861ac024bc2d764a66b7f814034deffe41cb4b25b0c924b524230ef571d',
      'b51bfbe15bd8bf4179d959d0f661e5243e6740776eb999b94e696d2908101e1a',
    ],
    [
      'deaa78773701b72a4695f581ac04d37f340f2e8719b5be5134a60d32e86e5dc1',
      '30b94550cef129dab4b7e02e21fdace7da2496d7f24827155732a1547316ea5e',
    ],
  ].map(([generation, review]) => ({
    ...profiles,
    GENERATION: { ...profiles.GENERATION, fingerprint: generation },
    REVIEW: { ...profiles.REVIEW, fingerprint: review },
  }));
  for (const prior of historical) {
    expect(plan(prior)).toEqual({
      current: false,
      target: {
        GENERATION: profiles.GENERATION.fingerprint,
        REVIEW: profiles.REVIEW.fingerprint,
      },
    });
  }
  const versions = [...historical, profiles];
  for (const generation of versions) {
    for (const review of versions) {
      if (generation !== review)
        expect(() => plan({ ...generation, REVIEW: review.REVIEW })).toThrow(
          'PRINCIPAL_AI_UNRECOGNIZED_PROMPTS',
        );
    }
  }
  expect(() =>
    plan({
      ...profiles,
      EMBEDDING: { ...profiles.EMBEDDING, fingerprint: 'a'.repeat(64) },
    }),
  ).toThrow('PRINCIPAL_AI_EMBEDDING_CHANGED');
  expect(() =>
    plan({
      ...profiles,
      REVIEW: { ...profiles.REVIEW, inputMicroUsdPerMillion: '9999' },
    }),
  ).toThrow('PRINCIPAL_AI_RATES_CHANGED');
  expect(() =>
    plan({
      ...profiles,
      GENERATION: { ...profiles.GENERATION, model: 'other-model' },
    }),
  ).toThrow('PRINCIPAL_AI_PROFILE_CHANGED');
});
