import {
  evaluationProviderFingerprint,
  HELP_LIMITS,
  HELP_QUERY_VERSION,
  HELP_GENERATION_REQUEST_POLICY_VERSION,
  MATERIAL_INGESTION_LIMITS,
  TOKENIZER_VERSION,
} from '@alunza/ai';
import { materials } from '../fixtures/demo/materials.mjs';
import { localCalibrationHoldout } from '../fixtures/ai/local-calibration-holdout.mjs';
import { localAiExamples } from './local-ai-cases.mjs';
import { evaluationPlanSchema } from './evaluation-manifest.mjs';
import { localAiTarget } from './local-target.mjs';

export const deliveryCeilingMicroUsd = 5_000_000n;
const meters = {
  embedding: 'text-embedding-3-small-glbl Tokens',
  input: 'gpt 4.1 mini Inp glbl Tokens',
  output: 'gpt 4.1 mini Outp glbl Tokens',
};
export async function verifyRetailRates() {
  const url = new URL('https://prices.azure.com/api/retail/prices');
  url.searchParams.set('currencyCode', 'USD');
  url.searchParams.set(
    '$filter',
    "armRegionName eq 'northcentralus' and productName eq 'Azure OpenAI' and (contains(skuName,'4.1 mini') or contains(skuName,'embedding-3-small'))",
  );
  const response = await fetch(url, {
    redirect: 'error',
    signal: AbortSignal.timeout(30000),
  });
  if (!response.ok) throw new Error('LOCAL_AI_PRICE_LOOKUP_FAILED');
  const prices = await response.json();
  const result = {};
  for (const [key, name] of Object.entries(meters)) {
    const rows = prices.Items.filter(
      (row) =>
        row.meterName === name &&
        row.unitOfMeasure === '1K' &&
        row.currencyCode === 'USD' &&
        row.armRegionName === 'northcentralus' &&
        row.type === 'Consumption',
    );
    if (rows.length !== 1 || !(rows[0].retailPrice > 0))
      throw new Error('LOCAL_AI_PRICE_UNAVAILABLE');
    result[key] = String(Math.ceil(rows[0].retailPrice * 1e9));
  }
  return {
    url: url.href,
    checkedAt: new Date().toISOString(),
    microUsdPerMillion: result,
  };
}
const charge = (tokens, rate) =>
  (BigInt(tokens) * BigInt(rate) + 999_999n) / 1_000_000n;
export function localAiBudgets(profiles, latency, calibrationProtocol) {
  const limits = HELP_LIMITS;
  const e = profiles.EMBEDDING,
    g = profiles.GENERATION,
    r = profiles.REVIEW;
  function embedding(calls, tokens) {
    return {
      maxCalls: calls,
      maxInputTokens: calls * tokens,
      maxOutputTokens: 0,
      maxCostMicroUsd: String(
        BigInt(calls) * charge(tokens, e.inputMicroUsdPerMillion),
      ),
    };
  }
  function helps(count) {
    const cost =
      charge(limits.queryTokens, e.inputMicroUsdPerMillion) +
      charge(limits.callInputTokens, g.inputMicroUsdPerMillion) +
      charge(limits.generationOutputTokens, g.outputMicroUsdPerMillion) +
      charge(limits.callInputTokens, r.inputMicroUsdPerMillion) +
      charge(limits.verificationOutputTokens, r.outputMicroUsdPerMillion);
    return {
      maxCalls: count * 3,
      maxInputTokens: count * (limits.queryTokens + 2 * limits.callInputTokens),
      maxOutputTokens:
        count *
        (limits.generationOutputTokens + limits.verificationOutputTokens),
      maxCostMicroUsd: String(BigInt(count) * cost),
    };
  }
  // Each selected profile binds 25 attempts and four admissions per attempt.
  let latencyActions = latency ? 100 : 0;
  if (latency === true) latencyActions = 200;
  const stages = {
    INGESTION: embedding(
      materials.length * 3,
      MATERIAL_INGESTION_LIMITS.chunkTokens *
        MATERIAL_INGESTION_LIMITS.embeddingBatchSize,
    ),
    CALIBRATION: embedding(
      calibrationProtocol
        ? 5 *
            localAiExamples.filter((example) => example.split === 'calibration')
              .length +
            localCalibrationHoldout.length
        : localAiExamples.length,
      limits.queryTokens,
    ),
    FUNCTIONAL: helps(4),
    EVALUATION: helps(latencyActions),
  };
  const global = {};
  for (const key of Object.keys(stages.INGESTION)) {
    const total = Object.values(stages).reduce(
      (value, stage) => value + BigInt(stage[key]),
      0n,
    );
    global[key] = key === 'maxCostMicroUsd' ? String(total) : Number(total);
  }
  if (BigInt(global.maxCostMicroUsd) > deliveryCeilingMicroUsd)
    throw new Error('LOCAL_AI_TOTAL_BUDGET_EXCEEDED');
  return { global, ...stages };
}
export function localAiPlan({
  provider,
  rates,
  fingerprint,
  authorization,
  latency,
  calibrationProtocol,
}) {
  if (
    provider.AI_EMBEDDING_MODEL !== 'text-embedding-3-small' ||
    provider.AI_GENERATION_MODEL !== 'gpt-4.1-mini-2025-04-14' ||
    provider.AI_VERIFICATION_MODEL !== provider.AI_GENERATION_MODEL ||
    provider.AI_AUTH_MODE !== 'api-key'
  )
    throw new Error('LOCAL_AI_MODEL_OR_RATE_MISMATCH');
  const azure = {
    baseURL: provider.AI_AZURE_BASE_URL,
    authMode: provider.AI_AUTH_MODE,
    tokenizer: provider.AI_GENERATION_TOKENIZER,
    embeddingDeployment: provider.AI_EMBEDDING_DEPLOYMENT,
    generationDeployment: provider.AI_GENERATION_DEPLOYMENT,
    verificationDeployment: provider.AI_VERIFICATION_DEPLOYMENT,
  };
  const prices = rates.microUsdPerMillion;
  const profiles = {};
  for (const phase of ['EMBEDDING', 'GENERATION', 'REVIEW']) {
    const embedding = phase === 'EMBEDDING';
    const profile = embedding
      ? {
          id: provider.AI_CONFIGURATION_ID,
          model: provider.AI_EMBEDDING_MODEL,
          dimensions: Number(provider.AI_EMBEDDING_DIMENSIONS),
        }
      : {
          id: provider.AI_GENERATION_CONFIGURATION_ID,
          model: provider.AI_GENERATION_MODEL,
        };
    const deployment = embedding
      ? azure.embeddingDeployment
      : phase === 'GENERATION'
        ? azure.generationDeployment
        : azure.verificationDeployment;
    profiles[phase] = {
      ...profile,
      fingerprint: evaluationProviderFingerprint({
        phase,
        provider: 'AZURE',
        profile,
        azure: {
          baseURL: azure.baseURL,
          authMode: azure.authMode,
          deployment,
          ...(!embedding ? { tokenizer: azure.tokenizer } : {}),
        },
      }),
      inputMicroUsdPerMillion: embedding ? prices.embedding : prices.input,
      outputMicroUsdPerMillion: embedding ? '0' : prices.output,
    };
  }
  const target = localAiTarget;
  return evaluationPlanSchema.parse({
    schemaVersion: 2,
    operation: 'help-product-evaluation',
    environment: 'LAB-EVAL',
    provider: 'AZURE',
    destination: {
      apiOrigin: target.apiUrl,
      authOrigin: target.authUrl,
      operationsOrigin: `http://127.0.0.1:${target.operationsPort}`,
      projectId: target.projectId,
    },
    candidateFingerprint: fingerprint,
    corpusVersion: 'help-evaluation-1',
    tokenizerVersion: TOKENIZER_VERSION,
    queryVersion: HELP_QUERY_VERSION,
    authorization,
    priceVersion: `azure-retail-northcentralus-global-${rates.checkedAt.slice(0, 10)}`,
    generationRequestPolicyVersion: HELP_GENERATION_REQUEST_POLICY_VERSION,
    ...(calibrationProtocol && { calibrationProtocol }),
    profiles,
    azure,
    budgets: localAiBudgets(profiles, latency, calibrationProtocol),
    latency: {
      serialAttempts: latency === 'concurrent' ? 0 : 25,
      concurrentAttempts: latency === 'serial' ? 0 : 25,
      concurrency: 4,
      helpsPerAttempt: 4,
    },
  });
}
