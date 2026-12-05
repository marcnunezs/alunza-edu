import {
  HELP_QUERY_VERSION,
  HELP_PROMPT_VERSION,
  HELP_VERIFICATION_PROMPT_VERSION,
  HELP_SCHEMA_VERSION,
  HELP_GENERATION_REQUEST_POLICY_VERSION,
  buildHelpInput,
  TOKENIZER_VERSION,
  verifiedHelpCalibrationHash,
} from '@alunza/ai';
import { createHash } from 'node:crypto';
import type { HelpContext, RetrievedChunk } from '@alunza/ai';
import { loadConfig } from '../config';
import {
  configuredHelpProviderMode,
  productionHelpFactory,
} from './help.ports';
const environment = {
  ENVIRONMENT: 'test',
  APP_ORIGIN: 'http://localhost:3000',
  DATABASE_URL: 'postgresql://alunza_app:unit-only@127.0.0.1:55322/postgres',
  SUPABASE_JWKS_URL: 'http://127.0.0.1:55321/auth/v1/.well-known/jwks.json',
  SUPABASE_JWT_ISSUER: 'http://127.0.0.1:55321/auth/v1',
  AI_AZURE_BASE_URL: 'https://help.openai.azure.com/openai/v1/',
  AI_AUTH_MODE: 'azure-cli',
  AI_GENERATION_DEPLOYMENT: 'help',
  AI_GENERATION_MODEL: 'gpt-4o',
  AI_GENERATION_CONFIGURATION_ID: 'help-v1',
  AI_GENERATION_TOKENIZER: 'o200k_base',
  AI_EMBEDDING_DEPLOYMENT: 'embed',
  AI_EMBEDDING_MODEL: 'text-embedding-3-small',
  AI_EMBEDDING_DIMENSIONS: '1536',
  AI_CONFIGURATION_ID: 'embed-v1',
  HELP_CALIBRATION_CORPUS_SHA256: 'a'.repeat(64),
  HELP_CALIBRATION_JSON: JSON.stringify({
    version: 'help-evidence-2',
    origin: 'AZURE',
    runId: 'a0000000-0000-4000-8000-000000000001',
    evidenceHash: 'c'.repeat(64),
    corpusManifestHash: 'd'.repeat(64),
    receiptCount: 6,
    observationCount: 6,
    measurement: {
      version: 'help-evidence-1',
      measurementProvider: 'azure',
      binding: {
        configurationId: 'embed-v1',
        embeddingModel: 'text-embedding-3-small',
        dimensions: 1536,
        tokenizerVersion: TOKENIZER_VERSION,
        queryVersion: HELP_QUERY_VERSION,
        corpusHash: 'a'.repeat(64),
      },
      acceptanceThreshold: 0.1,
      calibrationCases: 4,
      validationCases: 2,
      validationSupported: 1,
      validationAccepted: 1,
      falseAcceptances: 0,
      casesHash: 'b'.repeat(64),
    },
  }),
};
// An explicit unit trust input exercises the pure factory; production obtains
// this digest independently from the durable evaluation repository.
const trustedHash = verifiedHelpCalibrationHash(
  environment.HELP_CALIBRATION_JSON,
);
describe('explicit return lesson for the sum exercise', () => {
  const exerciseVersionId = 'a0000000-0000-4000-8000-000000000002';
  const sourceVersionId = 'a0000000-0000-4000-8000-000000000003';
  const binding = { exerciseVersionId, sourceVersionId };
  const context: HelpContext = {
    attemptId: 'a0000000-0000-4000-8000-000000000004',
    exerciseVersionId,
    statement: 'Implementa solve(a, b) para retornar la suma de ambos números.',
    concepts: ['Funciones'],
    code: 'module.exports.solve=(a,b)=>{a+b;};',
    diagnosisCode: 'FAILED_TEST',
    infrastructureStatus: 'OK',
    visibleTests: [{ id: 'addition', passed: false }],
  };
  const chunk: RetrievedChunk = {
    source_id: 'a0000000-0000-4000-8000-000000000005',
    source_version_id: sourceVersionId,
    chunk_id: 'a0000000-0000-4000-8000-000000000006',
    locator: 'Página 1',
    distance: 0.56,
    text: 'La instrucción return entrega el resultado de la llamada.',
  };
  const policy = (bindings = [binding]) =>
    productionHelpFactory(
      {
        ...loadConfig(environment),
        principalAiAllocation: context.attemptId,
        principalAiLessonSources: bindings,
      },
      trustedHash,
    )()!.evidence;
  test.each([
    ['module.exports.solve=(a,b)=>{a+b;};', 'FAILED_TEST'],
    ['module.exports.solve = (a, b) => { a + b; };', 'RUNTIME_ERROR'],
    ['module.exports.solve=function solve(){return null;};', 'FAILED_TEST'],
    [
      'module.exports.solve=(left,right)=>{console.log(left+right);};',
      'FAILED_TEST',
    ],
    ['module.exports.solve=(a,b)=>{const total=b+a;};', 'FAILED_TEST'],
    ['module.exports.solve=function solve(a,b){return a+b;};', 'SUCCESS'],
    [
      'function solve(a,b){ return a+b; }\nmodule.exports.solve = solve;',
      'SUCCESS',
    ],
    ['module.exports.solve=(left,right)=>left-(-right);', 'SUCCESS'],
  ] as const)(
    'returns the retrieved document for the applicable sum form %s',
    (code, diagnosisCode) => {
      const saved = Object.freeze({
        ...context,
        code,
        diagnosisCode,
      });
      const result = policy().select([chunk], saved);
      expect(result.reason).toBe('SUPPORTED');
      expect(saved.diagnosisCode).toBe(diagnosisCode);
      expect(result.chunks).toHaveLength(1);
      expect(result.chunks[0]).toBe(chunk);
    },
  );
  test.each([
    { exerciseVersionId: context.attemptId },
    { code: 'module.exports.solve=(a,b)=>{/* return null */ return a-b;};' },
    {
      code: 'module.exports.solve=(a,b)=>{function unused(){return null;}return a-b;};',
    },
    { code: 'module.exports.solve=(a,b)=>a+b;' },
    { diagnosisCode: 'SUCCESS' as const },
    { diagnosisCode: 'SYNTAX_ERROR' as const },
    ...[
      'module.exports.solve=(a,b)=>{throw new Error();};',
      'module.exports.solve=(a,b)=>{console.log(a+b);};',
      'module.exports.solve=(a,b)=>{const total=a+b;};',
      'module.exports.solve=(a,b)=>null;',
      'module.exports.solve=(a,b)=>a+b;',
      'module.exports.solve=(n)=>{ n + 2n; };',
      'module.exports.solve=(n)=>{ n * unknown; };',
      'module.exports.solve=(n)=>{ n / 0; };',
      'module.exports.solve=(n=getValue())=>{ n * 2; };',
      'function local(n){n*2;} module.exports.solve=someOtherFunction;',
    ].map((code) => ({ diagnosisCode: 'RUNTIME_ERROR' as const, code })),
    {
      diagnosisCode: 'RUNTIME_ERROR' as const,
      infrastructureStatus: 'FAILED' as const,
    },
    { diagnosisCode: 'TIMEOUT' as const },
    {
      diagnosisCode: 'UNKNOWN' as const,
      infrastructureStatus: 'FAILED' as const,
    },
  ])('abstains for an unrelated attempt %j', (change) => {
    expect(policy().select([chunk], { ...context, ...change })).toEqual({
      reason: 'NO_EVIDENCE',
      chunks: [],
    });
  });
  const other = {
    ...chunk,
    source_version_id: context.attemptId,
    chunk_id: context.exerciseVersionId,
  };
  test.each([
    ['module.exports.solve=(n)=>{ n*2; };', 'RUNTIME_ERROR'],
    ['function doble(n){ return n+n; } module.exports.solve=doble;', 'SUCCESS'],
    ['module.exports.solve=(n)=>n*2;', 'SUCCESS'],
    ['module.exports.solve=(n)=>n;', 'SUCCESS'],
  ] as const)(
    'applies the same return lesson to another explicitly linked exercise: %s',
    (code, diagnosisCode) => {
      const double = {
        ...context,
        exerciseVersionId: context.attemptId,
        statement: 'Devuelve el doble del argumento.',
        code,
        diagnosisCode,
      };
      expect(
        policy([
          { exerciseVersionId: double.exerciseVersionId, sourceVersionId },
        ]).select([chunk], double),
      ).toEqual({ reason: 'SUPPORTED', chunks: [chunk] });
      expect(policy().select([chunk], double).reason).toBe('NO_EVIDENCE');
    },
  );
  const irrelevant =
    'Usa una condición para elegir la rama cuando el valor es negativo.';
  test.each([
    [other],
    [{ ...chunk, text: irrelevant }],
    [chunk, { ...other, text: irrelevant }],
    [chunk, { ...other, distance: 0.7 }],
    [
      { ...other, text: irrelevant },
      { ...chunk, distance: 0.7 },
    ],
  ])(
    'abstains for a wrong source, a tie or competing evidence',
    (...chunks) => {
      expect(policy().select(chunks, context)).toEqual({
        reason: 'NO_EVIDENCE',
        chunks: [],
      });
    },
  );
  test('retains calibrated evidence and stable identities for deployments without lesson links', () => {
    const calibrated = productionHelpFactory(
      loadConfig(environment),
      trustedHash,
    )()!.evidence;
    const withBinding = policy();
    expect(policy([]).version).toBe(`${calibrated.version}:activity-pdf-1`);
    expect(withBinding.version).not.toBe(calibrated.version);
    expect(withBinding.version).toBe(policy([binding, binding]).version);
    expect(withBinding.version).not.toBe(
      policy([{ ...binding, sourceVersionId: context.attemptId }]).version,
    );
    expect(withBinding.select([{ ...other, distance: 0.03 }], context)).toEqual(
      calibrated.select([{ ...other, distance: 0.03 }]),
    );
    expect(calibrated.select([chunk], context).reason).toBe('NO_EVIDENCE');
    expect(withBinding.select([chunk]).reason).toBe('NO_EVIDENCE');
  });
  test('uses corroborated passages from a teacher-assigned PDF without exposing retrieval metadata to the model', () => {
    const assigned = {
      ...other,
      activity_pdf: true as const,
      topic_overlap: true,
    };
    const unrelated = {
      ...chunk,
      activity_pdf: true as const,
      topic_overlap: false,
    };
    const result = policy([]).select([unrelated, assigned], context);
    expect(result).toEqual({ reason: 'SUPPORTED', chunks: [assigned] });
    const input = buildHelpInput({
      context,
      kind: 'HINT',
      hintLevel: 1,
      chunks: result.chunks,
    });
    expect(input.chunks[0]).toEqual(other);
    expect(policy([]).select([unrelated], context).reason).toBe('NO_EVIDENCE');
  });
  test('requires a principal allocation, an applicable context and a single authorized retrieval scope', () => {
    const assigned = {
      ...other,
      activity_pdf: true as const,
      topic_overlap: true,
    };
    expect(
      productionHelpFactory(
        loadConfig(environment),
        trustedHash,
      )()!.evidence.select([assigned], context).reason,
    ).toBe('NO_EVIDENCE');
    expect(
      policy([]).select([assigned, { ...chunk, distance: 0.01 }], context)
        .reason,
    ).toBe('NO_EVIDENCE');
    expect(
      policy([]).select([assigned], {
        ...context,
        infrastructureStatus: 'FAILED',
        diagnosisCode: 'UNKNOWN',
      }).reason,
    ).toBe('NO_EVIDENCE');
    expect(
      policy([]).select(
        [{ ...assigned, topic_overlap: false, distance: 0.03 }],
        context,
      ).reason,
    ).toBe('SUPPORTED');
  });
});
test('reports the configured tutor for new requests without invoking a provider', () => {
  const config = loadConfig({ ...environment, HELP_WORKER_ENABLED: 'true' });
  const testFactory = jest.fn();
  expect(configuredHelpProviderMode(config)).toBe('AZURE');
  expect(configuredHelpProviderMode(config, testFactory)).toBe('TEST');
  expect(testFactory).not.toHaveBeenCalled();
  expect(configuredHelpProviderMode({ ...config, helpCalibration: null })).toBe(
    'UNAVAILABLE',
  );
  expect(
    configuredHelpProviderMode(
      { ...config, helpWorkerEnabled: false },
      testFactory,
    ),
  ).toBe('UNAVAILABLE');
});
test('a prior generation request policy cannot reuse the recovery checkpoint identity', () => {
  const config = loadConfig(environment);
  const generation = config.azureGenerationConfiguration!;
  const original = {
    configurationId: generation.configurationId,
    baseURL: generation.baseURL,
    generationDeployment: generation.generationDeployment,
    generationModel: generation.generationModel,
    verificationDeployment: generation.verificationDeployment,
    verificationModel: generation.verificationModel,
    tokenizer: generation.tokenizer,
    promptVersion: HELP_PROMPT_VERSION,
    verificationPromptVersion: HELP_VERIFICATION_PROMPT_VERSION,
    schemaVersion: HELP_SCHEMA_VERSION,
  };
  const hash = (value: object) =>
    createHash('sha256').update(JSON.stringify(value)).digest('hex');
  const current = productionHelpFactory(config, trustedHash)()!;
  expect(current.configurationFingerprint).not.toBe(hash(original));
  expect(current.configurationFingerprint).toBe(
    hash({
      ...original,
      requestPolicyVersion: HELP_GENERATION_REQUEST_POLICY_VERSION,
    }),
  );
});
test('an uploaded calibration label or artifact does not establish server trust', () => {
  expect(productionHelpFactory(loadConfig(environment))()).toBeNull();
  expect(() =>
    productionHelpFactory(loadConfig(environment), 'e'.repeat(64))(),
  ).toThrow('CALIBRATION_INVALID');
});
test('runtime calibration requires an independently configured corpus binding', () => {
  expect(
    productionHelpFactory(
      loadConfig({ ...environment, HELP_CALIBRATION_CORPUS_SHA256: undefined }),
    )(),
  ).toBeNull();
  expect(() =>
    productionHelpFactory(
      loadConfig({
        ...environment,
        HELP_CALIBRATION_CORPUS_SHA256: 'c'.repeat(64),
      }),
      trustedHash,
    )(),
  ).toThrow('CALIBRATION_INVALID');
});
test.each([
  { AI_GENERATION_MODEL: 'gpt-4.1' },
  { AI_GENERATION_DEPLOYMENT: 'other-help' },
  { AI_VERIFICATION_MODEL: 'gpt-4.1' },
  { AI_VERIFICATION_DEPLOYMENT: 'review' },
  { AI_AZURE_BASE_URL: 'https://other.openai.azure.com/openai/v1/' },
])(
  'recovery fingerprint changes with concrete provider configuration %j',
  (patch) => {
    const original = productionHelpFactory(
      loadConfig(environment),
      trustedHash,
    )()!;
    const changed = productionHelpFactory(
      loadConfig({ ...environment, ...patch }),
      trustedHash,
    )()!;
    expect(changed.configurationId).toBe(original.configurationId);
    expect(changed.configurationFingerprint).not.toBe(
      original.configurationFingerprint,
    );
  },
);
