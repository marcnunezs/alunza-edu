import {
  AzureEmbeddingsAdapter,
  AzureHelpAdapter,
  exerciseReturnForm,
  HELP_QUERY_VERSION,
  HELP_PROMPT_VERSION,
  HELP_VERIFICATION_PROMPT_VERSION,
  HELP_SCHEMA_VERSION,
  HELP_GENERATION_REQUEST_POLICY_VERSION,
  TOKENIZER_VERSION,
  verifiedHelpEvidencePolicyFromArtifact,
} from '@alunza/ai';
import type {
  EmbeddingsPort,
  HelpContext,
  HelpGenerationPort,
  HelpVerificationPort,
  HelpTokenizer,
  RetrievedChunk,
} from '@alunza/ai';
import type { AppConfig } from '../config';
import type { HelpProviderMode } from '@alunza/contracts';
import { createHash } from 'node:crypto';

export const HELP_PROVIDER_FACTORY = Symbol('HELP_PROVIDER_FACTORY');
export const HELP_PROVIDER_MODE = Symbol('HELP_PROVIDER_MODE');

// Set by the private retrieval query after it checks this activity and version.
// buildHelpInput allowlists the fields transmitted to the provider.
export interface HelpSearchChunk extends RetrievedChunk {
  activity_pdf?: true;
  topic_overlap?: boolean;
}

// Describes the configured path for new requests, independently of older
// feedback, network health and whether a particular attempt has evidence.
export function configuredHelpProviderMode(
  config: AppConfig,
  testFactory?: HelpProviderFactory,
): HelpProviderMode {
  if (!config.helpWorkerEnabled) return 'UNAVAILABLE';
  if (testFactory) return 'TEST';
  if (
    config.azureEmbeddingConfiguration &&
    config.azureGenerationConfiguration &&
    config.helpCalibration?.version === 'help-evidence-2' &&
    config.helpCalibration.origin === 'AZURE' &&
    config.helpCalibrationCorpusHash
  )
    return 'AZURE';
  return 'UNAVAILABLE';
}
export interface HelpProviders {
  embeddings: EmbeddingsPort;
  generation: HelpGenerationPort;
  verification: HelpVerificationPort;
  tokenizer: HelpTokenizer;
  configurationId: string;
  configurationFingerprint: string;
  evidence: {
    version: string;
    select(
      chunks: readonly HelpSearchChunk[],
      context?: HelpContext,
    ): {
      chunks: readonly RetrievedChunk[];
      reason: 'SUPPORTED' | 'NO_EVIDENCE' | 'AMBIGUOUS_EVIDENCE';
    };
  };
}
function teachesReturn(text: string): boolean {
  const normalized = text.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase();
  return /(?:^|[.!?\n])\s*(?:(?:la\s+(?:instruccion|sentencia)\s+)?return)\s+(?:entrega|devuelve|retorna|comunica)\s+(?:el|un|su)\s+(?:valor|resultado)\b/u.test(
    normalized,
  );
}

function withLinkedReturnLesson(
  base: HelpProviders['evidence'],
  sources: AppConfig['principalAiLessonSources'],
): HelpProviders['evidence'] {
  if (!sources?.length) return base;
  const bindings = new Set(
    sources.map(
      ({ exerciseVersionId, sourceVersionId }) =>
        `${exerciseVersionId}/${sourceVersionId}`,
    ),
  );
  const hash = createHash('sha256')
    .update(JSON.stringify([...bindings].sort()))
    .digest('hex');
  return {
    version: `${base.version}:return-lesson-3:${hash}`,
    select(chunks, context) {
      const selection = base.select(chunks, context);
      const first = chunks[0];
      if (
        selection.reason !== 'NO_EVIDENCE' ||
        !first ||
        !context ||
        context.infrastructureStatus !== 'OK' ||
        !bindings.has(
          `${context.exerciseVersionId}/${first.source_version_id}`,
        ) ||
        !teachesReturn(first.text)
      )
        return selection;
      if (
        chunks
          .slice(1)
          .some(
            (item) =>
              item.distance <= first.distance ||
              (item.source_version_id !== first.source_version_id &&
                teachesReturn(item.text)),
          )
      )
        return selection;
      const form = exerciseReturnForm(context.code);
      // The runner can record RUNTIME_ERROR for an undefined return value.
      // Only a pure arithmetic statement qualifies here. A call may itself throw.
      const applicable =
        (context.diagnosisCode === 'RUNTIME_ERROR' &&
          form === 'bare-calculation') ||
        (context.diagnosisCode === 'SUCCESS' &&
          form === 'returns-parameter-value') ||
        (context.diagnosisCode === 'FAILED_TEST' &&
          (form === 'bare-calculation' ||
            form === 'unreturned-calculation' ||
            form === 'returns-null'));
      return applicable ? { chunks: [first], reason: 'SUPPORTED' } : selection;
    },
  };
}

// A teacher-assigned PDF is a new corpus, outside the original calibration
// sample. When vector distance alone abstains, require independent topic
// overlap before presenting any passages to the generator and its reviewer.
function withActivityPdfs(
  base: HelpProviders['evidence'],
): HelpProviders['evidence'] {
  return {
    version: `${base.version}:activity-pdf-1`,
    select(chunks, context) {
      const ranked = base.select(chunks, context);
      if (!chunks.some((chunk) => chunk.activity_pdf)) return ranked;
      if (
        !context ||
        context.infrastructureStatus !== 'OK' ||
        chunks.some((chunk) => !chunk.activity_pdf)
      )
        return { chunks: [], reason: 'NO_EVIDENCE' };
      if (ranked.reason !== 'NO_EVIDENCE') return ranked;
      const matched = chunks.filter((chunk) => chunk.topic_overlap === true);
      return matched.length ? { chunks: matched, reason: 'SUPPORTED' } : ranked;
    },
  };
}
export type HelpProviderFactory = () =>
  HelpProviders | null | Promise<HelpProviders | null>;
export function productionHelpFactory(
  config: AppConfig,
  trustedEvidenceHash?: string,
): () => HelpProviders | null {
  return () => {
    const embedding = config.azureEmbeddingConfiguration;
    const generation = config.azureGenerationConfiguration;
    const artifact = config.helpCalibration;
    if (
      !embedding ||
      !generation ||
      !artifact ||
      !config.helpCalibrationCorpusHash ||
      !trustedEvidenceHash ||
      artifact.version !== 'help-evidence-2'
    )
      return null;
    const evidence = verifiedHelpEvidencePolicyFromArtifact(
      artifact,
      {
        configurationId: embedding.configurationId,
        embeddingModel: embedding.embeddingModel,
        dimensions: embedding.dimensions,
        tokenizerVersion: TOKENIZER_VERSION,
        queryVersion: HELP_QUERY_VERSION,
        corpusHash: config.helpCalibrationCorpusHash,
      },
      trustedEvidenceHash,
    );
    // A separate adapter per job keeps last-call usage from racing with other
    // jobs or the independent document-ingestion worker.
    const adapter = new AzureHelpAdapter(generation);
    const selection = config.principalAiAllocation
      ? withActivityPdfs(
          withLinkedReturnLesson(evidence, config.principalAiLessonSources),
        )
      : evidence;
    return {
      embeddings: new AzureEmbeddingsAdapter(embedding),
      generation: adapter,
      verification: adapter,
      tokenizer: generation.tokenizer,
      configurationId: generation.configurationId,
      configurationFingerprint: createHash('sha256')
        .update(
          JSON.stringify({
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
            requestPolicyVersion: HELP_GENERATION_REQUEST_POLICY_VERSION,
          }),
        )
        .digest('hex'),
      evidence: selection,
    };
  };
}
