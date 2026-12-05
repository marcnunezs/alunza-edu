import { z } from 'zod';
import { X509Certificate } from 'node:crypto';
import { loadSandboxConfiguration } from './practice/sandbox-config';
import type { SandboxConfiguration } from './practice/sandbox-config';
import { loadDockerConfiguration } from './practice/docker-config';
import type { DockerConfiguration } from './practice/docker-config';
import {
  dedicatedVmProfileSchema,
  loadLocalVmConfiguration,
  matchesDedicatedVmEnvironment,
} from './practice/local-vm-config';
import type { LocalVmConfiguration } from './practice/local-vm-config';
import {
  azureEmbeddingConfigurationFromEnv,
  azureGenerationConfigurationFromEnv,
  parseHelpCalibrationArtifact,
  parseVerifiedHelpCalibrationArtifact,
} from '@alunza/ai';
import type {
  AzureEmbeddingConfiguration,
  AzureGenerationConfiguration,
  HelpCalibrationArtifact,
  VerifiedHelpCalibrationArtifact,
} from '@alunza/ai';

export const APP_CONFIG = Symbol('APP_CONFIG');

const webUrl = z.url().refine((value) => {
  if (!URL.canParse(value)) return false;
  const url = new URL(value);
  return (
    !url.username &&
    !url.password &&
    (url.protocol === 'https:' ||
      (url.protocol === 'http:' &&
        ['localhost', '127.0.0.1', '[::1]'].includes(url.hostname)))
  );
});

const environmentSchema = z.object({
  PRACTICE_VM_PREPRODUCTION_PROFILE: dedicatedVmProfileSchema.optional(),
  ENVIRONMENT: z
    .enum(['local', 'test', 'evaluation', 'preproduction', 'production'])
    .default('local'),
  ALUNZA_TEST_DASHBOARD_TIMINGS: z.enum(['0', '1']).default('0'),
  RELEASE_ID: z
    .string()
    .regex(/^[a-f0-9]{40}$/)
    .optional(),
  DATABASE_SSL_CA: z.string().min(1).optional(),
  PORT: z.coerce.number().int().min(0).max(65535).default(4000),
  HOST: z.string().min(1).default('127.0.0.1'),
  APP_ORIGIN: webUrl,
  ALLOWED_ORIGINS: z.string().optional(),
  DATABASE_URL: z.url().refine((value) => {
    if (!URL.canParse(value)) return false;
    const url = new URL(value);
    return (
      ['postgres:', 'postgresql:'].includes(url.protocol) && !!url.username
    );
  }),
  SUPABASE_JWKS_URL: z.url(),
  SUPABASE_JWT_ISSUER: webUrl,
  SUPABASE_JWT_AUDIENCE: z.literal('authenticated').default('authenticated'),
  INVITATION_WORKER_ENABLED: z.enum(['true', 'false']).default('false'),
  MATERIALS_WORKER_ENABLED: z.enum(['true', 'false']).default('false'),
  HELP_WORKER_ENABLED: z.enum(['true', 'false']).default('false'),
  ALUNZA_PRINCIPAL_AI_ALLOCATION: z.uuid().optional(),
  HELP_WORKER_CONCURRENCY: z.coerce.number().int().min(1).max(4).default(1),
  SIGNALS_WORKER_ENABLED: z.enum(['true', 'false']).default('false'),
  EVALUATION_ENABLED: z.enum(['true', 'false']).default('false'),
  EVALUATION_OPERATIONS_PORT: z.coerce
    .number()
    .int()
    .min(1)
    .max(65535)
    .default(4401),
  HELP_CALIBRATION_CORPUS_SHA256: z
    .string()
    .regex(/^[a-f0-9]{64}$/)
    .optional(),
  PRACTICE_RUNNER_ENABLED: z.enum(['true', 'false']).default('false'),
  PRACTICE_RUNNER_PROVIDER: z
    .enum(['docker', 'vercel', 'local-vm'])
    .default('docker'),
  PRACTICE_ACTOR_CONCURRENCY: z.coerce.number().int().min(1).max(10).default(1),
  PRACTICE_SUBMIT_ACTOR_CONCURRENCY: z.coerce
    .number()
    .int()
    .min(1)
    .max(10)
    .default(2),
  PRACTICE_ORGANIZATION_CONCURRENCY: z.coerce
    .number()
    .int()
    .min(1)
    .max(32)
    .default(4),
  PRACTICE_ACTOR_REQUESTS_PER_MINUTE: z.coerce
    .number()
    .int()
    .min(1)
    .max(120)
    .default(10),
  SUPABASE_URL: z.url().optional(),
  SUPABASE_PUBLISHABLE_KEY: z.string().min(1).optional(),
  SUPABASE_SECRET_KEY: z.string().min(1).optional(),
  INVITATION_CALLBACK_URL: webUrl.optional(),
});

export interface AppConfig {
  environment: 'local' | 'test' | 'evaluation' | 'preproduction' | 'production';
  dashboardTimingsEnabled?: boolean;
  evaluation?: Readonly<{ enabled: boolean; operationsPort: number }>;
  releaseId: string;
  port: number;
  host: string;
  allowedOrigins: readonly string[];
  databaseUrl: string;
  databaseSsl:
    | false
    | Readonly<{ ca: string; rejectUnauthorized: true; servername: string }>;
  jwksUrl: string;
  jwtIssuer: string;
  jwtAudience: 'authenticated';
  invitationWorkerEnabled: boolean;
  materialsWorkerEnabled: boolean;
  materialsLeaseMs: number;
  materialsPollMs: number;
  materialsRetryDelaysMs: readonly number[];
  azureEmbeddingConfiguration: AzureEmbeddingConfiguration | null;
  azureGenerationConfiguration: AzureGenerationConfiguration | null;
  helpCalibration:
    HelpCalibrationArtifact | VerifiedHelpCalibrationArtifact | null;
  helpCalibrationCorpusHash: string | null;
  helpWorkerEnabled: boolean;
  principalAiAllocation?: string;
  principalAiLessonSources?: {
    exerciseVersionId: string;
    sourceVersionId: string;
  }[];
  helpWorkerConcurrency: number;
  signalsWorkerEnabled: boolean;
  practiceRunnerEnabled: boolean;
  practiceRunnerProvider?: 'docker' | 'vercel' | 'local-vm';
  sandboxConfiguration?: SandboxConfiguration;
  dockerConfiguration?: DockerConfiguration;
  localVmConfiguration?: LocalVmConfiguration;
  practiceQuotas: Readonly<{
    actorConcurrency: number;
    submitActorConcurrency: number;
    organizationConcurrency: number;
    actorRequestsPerMinute: number;
  }>;
  supabaseUrl?: string;
  supabasePublishableKey?: string;
  supabaseSecretKey?: string;
  invitationCallbackUrl: string;
}

export class ConfigurationError extends Error {
  constructor(readonly fields: string[]) {
    super(`Configuración inválida: ${fields.join(', ')}`);
  }
}

export function canRecoverExecutions(config: AppConfig): boolean {
  if (config.environment === 'production') return false;
  if (config.environment !== 'preproduction') return true;
  return (
    (config.practiceRunnerProvider === 'vercel' &&
      !!config.sandboxConfiguration) ||
    (config.practiceRunnerProvider === 'local-vm' &&
      !!config.localVmConfiguration)
  );
}

export function loadConfig(env: NodeJS.ProcessEnv = process.env): AppConfig {
  const result = environmentSchema.safeParse(env);
  if (!result.success) {
    throw new ConfigurationError([
      ...new Set(result.error.issues.map((issue) => String(issue.path[0]))),
    ]);
  }
  const value = result.data;
  if (
    value.ALUNZA_TEST_DASHBOARD_TIMINGS === '1' &&
    value.ENVIRONMENT !== 'test'
  )
    throw new ConfigurationError(['ALUNZA_TEST_DASHBOARD_TIMINGS']);
  const local = ['local', 'test', 'evaluation'].includes(value.ENVIRONMENT);
  if (
    value.ALUNZA_PRINCIPAL_AI_ALLOCATION &&
    (value.ENVIRONMENT !== 'local' ||
      value.HOST !== '127.0.0.1' ||
      value.PORT !== 4360 ||
      new URL(value.DATABASE_URL).port !== '23422' ||
      new URL(value.DATABASE_URL).hostname !== '127.0.0.1' ||
      value.SUPABASE_JWKS_URL !==
        'http://127.0.0.1:23421/auth/v1/.well-known/jwks.json' ||
      value.SUPABASE_JWT_ISSUER !== 'http://127.0.0.1:23421/auth/v1')
  )
    throw new ConfigurationError(['ALUNZA_PRINCIPAL_AI_ALLOCATION']);
  let principalAiLessonSources: AppConfig['principalAiLessonSources'];
  if (env.ALUNZA_PRINCIPAL_AI_LESSON_SOURCES) {
    try {
      if (!value.ALUNZA_PRINCIPAL_AI_ALLOCATION) throw new Error();
      principalAiLessonSources = z
        .array(
          z.strictObject({
            exerciseVersionId: z.uuid(),
            sourceVersionId: z.uuid(),
          }),
        )
        .max(100)
        .parse(JSON.parse(env.ALUNZA_PRINCIPAL_AI_LESSON_SOURCES));
    } catch {
      throw new ConfigurationError(['ALUNZA_PRINCIPAL_AI_LESSON_SOURCES']);
    }
  }
  const dedicatedVmProfile =
    value.PRACTICE_VM_PREPRODUCTION_PROFILE !== undefined;
  if (dedicatedVmProfile && !matchesDedicatedVmEnvironment(env))
    throw new ConfigurationError(['PRACTICE_VM_PREPRODUCTION_PROFILE']);
  let localVmConfiguration: LocalVmConfiguration | undefined;
  try {
    localVmConfiguration = loadLocalVmConfiguration(env);
  } catch {
    throw new ConfigurationError(['PRACTICE_LOCAL_VM_CONFIGURATION']);
  }
  if (
    localVmConfiguration &&
    ((!['local', 'test'].includes(value.ENVIRONMENT) && !dedicatedVmProfile) ||
      value.PRACTICE_RUNNER_PROVIDER !== 'local-vm')
  )
    throw new ConfigurationError(['PRACTICE_LOCAL_VM_CONFIGURATION']);
  let dockerConfiguration: DockerConfiguration | undefined;
  try {
    dockerConfiguration = loadDockerConfiguration(env);
  } catch {
    throw new ConfigurationError(['PRACTICE_DOCKER_CONFIGURATION']);
  }
  if (
    dockerConfiguration &&
    (!local || value.PRACTICE_RUNNER_PROVIDER !== 'docker')
  )
    throw new ConfigurationError(['PRACTICE_DOCKER_CONFIGURATION']);
  if (value.ENVIRONMENT === 'evaluation') {
    const database = new URL(value.DATABASE_URL);
    const destination = [
      { api: 4400, operations: 4401, database: '19422', auth: 19421 },
      { api: 4460, operations: 4461, database: '26422', auth: 26421 },
    ].find((profile) => profile.api === value.PORT);
    if (
      value.EVALUATION_ENABLED !== 'true' ||
      value.HOST !== '127.0.0.1' ||
      !['127.0.0.1', 'localhost'].includes(database.hostname) ||
      !destination ||
      database.port !== destination.database ||
      value.EVALUATION_OPERATIONS_PORT !== destination.operations ||
      value.SUPABASE_JWT_ISSUER !==
        `http://127.0.0.1:${destination.auth}/auth/v1`
    )
      throw new ConfigurationError(['EVALUATION_ISOLATION']);
  } else if (
    value.EVALUATION_ENABLED === 'true' &&
    value.ENVIRONMENT !== 'test'
  ) {
    throw new ConfigurationError(['EVALUATION_ENABLED']);
  }
  if (
    value.HELP_WORKER_CONCURRENCY > 1 &&
    !(value.ENVIRONMENT === 'evaluation' && value.PORT === 4460)
  )
    throw new ConfigurationError(['HELP_WORKER_CONCURRENCY']);
  let azureEmbeddingConfiguration: AzureEmbeddingConfiguration | null = null;
  const generationSpecified = Object.keys(env).some(
    (key) => /^(AI_GENERATION_|AI_VERIFICATION_)/.test(key) && env[key],
  );
  const embeddingSpecified = Object.keys(env).some(
    (key) =>
      (/^AI_EMBEDDING_/.test(key) || key === 'AI_CONFIGURATION_ID') && env[key],
  );
  if (
    embeddingSpecified ||
    (!generationSpecified &&
      Object.keys(env).some((key) => key.startsWith('AI_') && env[key]))
  ) {
    try {
      azureEmbeddingConfiguration = azureEmbeddingConfigurationFromEnv(env);
    } catch {
      throw new ConfigurationError(['AI_EMBEDDING_CONFIGURATION']);
    }
  }
  let azureGenerationConfiguration: AzureGenerationConfiguration | null = null;
  if (generationSpecified) {
    try {
      azureGenerationConfiguration = azureGenerationConfigurationFromEnv(env);
    } catch {
      throw new ConfigurationError(['AI_GENERATION_CONFIGURATION']);
    }
  }
  let helpCalibration: AppConfig['helpCalibration'] = null;
  if (env.HELP_CALIBRATION_JSON) {
    try {
      const supplied = JSON.parse(env.HELP_CALIBRATION_JSON) as {
        version?: unknown;
      };
      helpCalibration =
        supplied.version === 'help-evidence-2'
          ? parseVerifiedHelpCalibrationArtifact(supplied)
          : parseHelpCalibrationArtifact(supplied);
    } catch {
      throw new ConfigurationError(['HELP_CALIBRATION_JSON']);
    }
  }
  if (
    value.MATERIALS_WORKER_ENABLED === 'true' &&
    (!value.SUPABASE_URL || !value.SUPABASE_SECRET_KEY)
  )
    throw new ConfigurationError(['SUPABASE_URL', 'SUPABASE_SECRET_KEY']);
  let sandboxConfiguration: SandboxConfiguration | undefined;
  if (value.PRACTICE_RUNNER_PROVIDER === 'vercel') {
    if (value.ENVIRONMENT !== 'preproduction')
      throw new ConfigurationError(['PRACTICE_RUNNER_PROVIDER']);
    try {
      sandboxConfiguration = loadSandboxConfiguration(
        env,
        value.PRACTICE_RUNNER_ENABLED === 'true',
        value.RELEASE_ID,
      );
    } catch {
      throw new ConfigurationError([
        'SANDBOX_CAMPAIGN_FILE',
        'SANDBOX_CONFIGURATION',
      ]);
    }
  } else if (
    !local &&
    !dedicatedVmProfile &&
    value.PRACTICE_RUNNER_ENABLED === 'true'
  ) {
    throw new ConfigurationError(['PRACTICE_RUNNER_ENABLED']);
  }
  if (
    (value.PRACTICE_RUNNER_PROVIDER === 'vercel' || dedicatedVmProfile) &&
    (value.PRACTICE_ACTOR_CONCURRENCY !== 1 ||
      value.PRACTICE_SUBMIT_ACTOR_CONCURRENCY !== 2 ||
      value.PRACTICE_ORGANIZATION_CONCURRENCY !== 4 ||
      value.PRACTICE_ACTOR_REQUESTS_PER_MINUTE !== 10)
  )
    throw new ConfigurationError(['PRACTICE_QUOTAS']);
  const jwksUrl = new URL(value.SUPABASE_JWKS_URL);
  const dockerLocalJwks =
    local &&
    jwksUrl.protocol === 'http:' &&
    jwksUrl.hostname === 'host.docker.internal' &&
    !jwksUrl.username &&
    !jwksUrl.password;
  if (!webUrl.safeParse(value.SUPABASE_JWKS_URL).success && !dockerLocalJwks) {
    throw new ConfigurationError(['SUPABASE_JWKS_URL']);
  }
  const origins = (value.ALLOWED_ORIGINS ?? value.APP_ORIGIN)
    .split(',')
    .map((origin) => origin.trim());
  if (
    origins.some(
      (origin) =>
        !webUrl.safeParse(origin).success || new URL(origin).origin !== origin,
    ) ||
    new URL(value.APP_ORIGIN).origin !== value.APP_ORIGIN ||
    !origins.includes(value.APP_ORIGIN)
  ) {
    throw new ConfigurationError(['APP_ORIGIN', 'ALLOWED_ORIGINS']);
  }
  const databaseUrl = new URL(value.DATABASE_URL);
  const invitationCallbackUrl =
    value.INVITATION_CALLBACK_URL ?? `${value.APP_ORIGIN}/acceso/invitacion`;
  const callback = new URL(invitationCallbackUrl);
  if (
    !origins.includes(callback.origin) ||
    callback.hash ||
    callback.search ||
    callback.pathname !== '/acceso/invitacion'
  ) {
    throw new ConfigurationError(['INVITATION_CALLBACK_URL']);
  }
  if (
    value.INVITATION_WORKER_ENABLED === 'true' &&
    (!value.SUPABASE_URL ||
      !value.SUPABASE_SECRET_KEY ||
      !value.SUPABASE_PUBLISHABLE_KEY)
  ) {
    throw new ConfigurationError([
      'SUPABASE_URL',
      'SUPABASE_PUBLISHABLE_KEY',
      'SUPABASE_SECRET_KEY',
    ]);
  }
  if (value.SUPABASE_URL) {
    const transport = new URL(value.SUPABASE_URL);
    const docker =
      local &&
      transport.protocol === 'http:' &&
      transport.hostname === 'host.docker.internal';
    if (
      (!webUrl.safeParse(value.SUPABASE_URL).success && !docker) ||
      transport.username ||
      transport.password ||
      transport.search ||
      transport.hash ||
      transport.pathname !== '/'
    ) {
      throw new ConfigurationError(['SUPABASE_URL']);
    }
    if (!local && `${transport.origin}/auth/v1` !== value.SUPABASE_JWT_ISSUER)
      throw new ConfigurationError(['SUPABASE_URL']);
  }
  let databaseSsl: AppConfig['databaseSsl'] = false;
  if (!local && !dedicatedVmProfile) {
    const remoteHttps = (input: string) => {
      const url = new URL(input);
      return (
        url.protocol === 'https:' &&
        ![
          'localhost',
          '127.0.0.1',
          '[::1]',
          '0.0.0.0',
          'host.docker.internal',
        ].includes(url.hostname) &&
        !url.hash &&
        !url.search
      );
    };
    if (!value.RELEASE_ID) throw new ConfigurationError(['RELEASE_ID']);
    if (!origins.every(remoteHttps))
      throw new ConfigurationError(['APP_ORIGIN', 'ALLOWED_ORIGINS']);
    if (
      !remoteHttps(value.SUPABASE_JWT_ISSUER) ||
      new URL(value.SUPABASE_JWT_ISSUER).pathname !== '/auth/v1'
    )
      throw new ConfigurationError(['SUPABASE_JWT_ISSUER']);
    if (
      !remoteHttps(value.SUPABASE_JWKS_URL) ||
      value.SUPABASE_JWKS_URL !==
        `${value.SUPABASE_JWT_ISSUER}/.well-known/jwks.json`
    )
      throw new ConfigurationError(['SUPABASE_JWKS_URL']);
    // pg connection-string SSL parameters replace the explicit TLS object.
    // Remote URLs therefore contain no query options; all TLS policy is here.
    if (
      databaseUrl.search ||
      databaseUrl.hash ||
      !databaseUrl.hostname ||
      [
        'localhost',
        '127.0.0.1',
        '[::1]',
        '0.0.0.0',
        'host.docker.internal',
      ].includes(databaseUrl.hostname) ||
      !/^alunza_app(?:\.[a-z0-9]+)?$/.test(databaseUrl.username)
    )
      throw new ConfigurationError(['DATABASE_URL']);
    if (!value.DATABASE_SSL_CA)
      throw new ConfigurationError(['DATABASE_SSL_CA']);
    try {
      new X509Certificate(value.DATABASE_SSL_CA);
    } catch {
      throw new ConfigurationError(['DATABASE_SSL_CA']);
    }
    databaseSsl = Object.freeze({
      ca: value.DATABASE_SSL_CA,
      rejectUnauthorized: true,
      servername: databaseUrl.hostname,
    });
  }
  return Object.freeze({
    environment: value.ENVIRONMENT,
    dashboardTimingsEnabled: value.ALUNZA_TEST_DASHBOARD_TIMINGS === '1',
    evaluation: Object.freeze({
      enabled: value.EVALUATION_ENABLED === 'true',
      operationsPort: value.EVALUATION_OPERATIONS_PORT,
    }),
    releaseId: value.RELEASE_ID ?? 'foundation-local',
    port: value.PORT,
    host: value.HOST,
    allowedOrigins: Object.freeze([...new Set(origins)]),
    databaseUrl: value.DATABASE_URL,
    databaseSsl,
    jwksUrl: value.SUPABASE_JWKS_URL,
    jwtIssuer: value.SUPABASE_JWT_ISSUER,
    jwtAudience: value.SUPABASE_JWT_AUDIENCE,
    invitationWorkerEnabled: value.INVITATION_WORKER_ENABLED === 'true',
    materialsWorkerEnabled: value.MATERIALS_WORKER_ENABLED === 'true',
    materialsLeaseMs: 60_000,
    materialsPollMs: 500,
    materialsRetryDelaysMs: Object.freeze([5_000, 30_000]),
    azureEmbeddingConfiguration,
    azureGenerationConfiguration,
    helpCalibration,
    helpCalibrationCorpusHash: value.HELP_CALIBRATION_CORPUS_SHA256 ?? null,
    helpWorkerEnabled: value.HELP_WORKER_ENABLED === 'true',
    principalAiAllocation: value.ALUNZA_PRINCIPAL_AI_ALLOCATION,
    principalAiLessonSources,
    helpWorkerConcurrency: value.HELP_WORKER_CONCURRENCY,
    signalsWorkerEnabled: value.SIGNALS_WORKER_ENABLED === 'true',
    practiceRunnerEnabled: value.PRACTICE_RUNNER_ENABLED === 'true',
    practiceRunnerProvider: value.PRACTICE_RUNNER_PROVIDER,
    ...(localVmConfiguration ? { localVmConfiguration } : {}),
    sandboxConfiguration,
    dockerConfiguration,
    practiceQuotas: Object.freeze({
      actorConcurrency: value.PRACTICE_ACTOR_CONCURRENCY,
      submitActorConcurrency: value.PRACTICE_SUBMIT_ACTOR_CONCURRENCY,
      organizationConcurrency: value.PRACTICE_ORGANIZATION_CONCURRENCY,
      actorRequestsPerMinute: value.PRACTICE_ACTOR_REQUESTS_PER_MINUTE,
    }),
    supabaseUrl: value.SUPABASE_URL,
    supabasePublishableKey: value.SUPABASE_PUBLISHABLE_KEY,
    supabaseSecretKey: value.SUPABASE_SECRET_KEY,
    invitationCallbackUrl,
  });
}
