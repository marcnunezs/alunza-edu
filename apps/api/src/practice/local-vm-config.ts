import { z } from 'zod';
import dedicatedVmKits from './dedicated-vm-kits.json';

export const dedicatedVmProfileSchema = z.enum(
  Object.keys(dedicatedVmKits) as (keyof typeof dedicatedVmKits)[],
);

// The API and its fixture services share a private loopback interface. The
// client checks the Unix socket and the broker's configured identity per call.
const campaignOrigin = z.url().refine((raw) => {
  const url = new URL(raw);
  return (
    url.protocol === 'http:' &&
    url.hostname === '127.0.0.1' &&
    Boolean(url.port) &&
    url.origin === raw
  );
});
const dedicatedVmEnvironment = z.object({
  PRACTICE_VM_PREPRODUCTION_PROFILE: dedicatedVmProfileSchema,
  ENVIRONMENT: z.literal('preproduction'),
  PRACTICE_RUNNER_PROVIDER: z.literal('local-vm'),
  HOST: z.literal('127.0.0.1'),
  PORT: z.string().regex(/^[1-9]\d{0,4}$/),
  APP_ORIGIN: campaignOrigin,
  ALLOWED_ORIGINS: campaignOrigin.optional(),
  RELEASE_ID: z.string().regex(/^[a-f0-9]{40}$/),
  SUPABASE_JWT_ISSUER: z.url(),
  SUPABASE_JWKS_URL: z.url(),
  SUPABASE_URL: campaignOrigin.optional(),
  DATABASE_URL: z.url().refine((raw) => {
    const url = new URL(raw);
    return (
      ['postgres:', 'postgresql:'].includes(url.protocol) &&
      url.hostname === '127.0.0.1' &&
      Boolean(url.port) &&
      /^\/[a-z_][a-z_0-9]*$/.test(url.pathname) &&
      url.username === 'alunza_app' &&
      Boolean(url.password) &&
      !url.search &&
      !url.hash
    );
  }),
  PRACTICE_LOCAL_VM_KIT_MANIFEST_SHA256: z.string(),
  PRACTICE_LOCAL_VM_GUEST_SHA256: z.string(),
  PRACTICE_LOCAL_VM_IMAGE: z.string(),
  INVITATION_WORKER_ENABLED: z.literal('false').optional(),
  MATERIALS_WORKER_ENABLED: z.literal('false').optional(),
  HELP_WORKER_ENABLED: z.literal('false').optional(),
  SIGNALS_WORKER_ENABLED: z.literal('false').optional(),
  SUPABASE_SECRET_KEY: z.undefined().optional(),
  DATABASE_SSL_CA: z.undefined().optional(),
});

export function matchesDedicatedVmEnvironment(env: NodeJS.ProcessEnv): boolean {
  const profile = dedicatedVmEnvironment.safeParse(env);
  if (!profile.success) return false;
  const values = profile.data;
  const kit = dedicatedVmKits[values.PRACTICE_VM_PREPRODUCTION_PROFILE];
  const auth = new URL(values.SUPABASE_JWT_ISSUER);
  const ports = [
    values.PORT,
    new URL(values.APP_ORIGIN).port,
    auth.port,
    new URL(values.DATABASE_URL).port,
  ];
  return (
    values.PRACTICE_LOCAL_VM_KIT_MANIFEST_SHA256 === kit.kitManifestSha256 &&
    values.PRACTICE_LOCAL_VM_GUEST_SHA256 === kit.guestSha256 &&
    values.PRACTICE_LOCAL_VM_IMAGE === kit.image &&
    campaignOrigin.safeParse(auth.origin).success &&
    values.SUPABASE_JWT_ISSUER === `${auth.origin}/auth/v1` &&
    values.SUPABASE_JWKS_URL ===
      `${values.SUPABASE_JWT_ISSUER}/.well-known/jwks.json` &&
    (!values.SUPABASE_URL || values.SUPABASE_URL === auth.origin) &&
    (!values.ALLOWED_ORIGINS || values.ALLOWED_ORIGINS === values.APP_ORIGIN) &&
    new Set(ports).size === ports.length &&
    !Object.keys(env).some((key) => key.startsWith('AI_') && env[key])
  );
}

export const localVmContextSchema = z.strictObject({
  provider: z.literal('local-vm'),
  image: z.string().regex(/^sha256:[a-f0-9]{64}$/),
  runnerVersion: z.literal('imp-03-quickjs.13'),
  hostId: z.uuid(),
  kitManifestSha256: z.string().regex(/^[a-f0-9]{64}$/),
  brokerVersion: z.literal('local-vm-broker-v1'),
  guestSha256: z.string().regex(/^[a-f0-9]{64}$/),
  brokerGeneration: z.uuid(),
});
export type LocalVmContext = z.infer<typeof localVmContextSchema>;
const configurationSchema = localVmContextSchema
  .omit({ brokerGeneration: true })
  .extend({
    socketPath: z
      .string()
      .min(1)
      .max(103)
      .regex(/^\/(?:[A-Za-z0-9_-]+\/)*[A-Za-z0-9_.-]+$/),
  });
export type LocalVmConfiguration = Readonly<
  z.infer<typeof configurationSchema>
>;

export function loadLocalVmConfiguration(
  env: NodeJS.ProcessEnv,
): LocalVmConfiguration | undefined {
  const present = Object.keys(env).some(
    (key) => key.startsWith('PRACTICE_LOCAL_VM_') && env[key] !== undefined,
  );
  if (!present && env.PRACTICE_RUNNER_PROVIDER !== 'local-vm') return undefined;
  return Object.freeze(
    configurationSchema.parse({
      provider: 'local-vm',
      image: env.PRACTICE_LOCAL_VM_IMAGE,
      runnerVersion: 'imp-03-quickjs.13',
      hostId: env.PRACTICE_LOCAL_VM_HOST_ID,
      kitManifestSha256: env.PRACTICE_LOCAL_VM_KIT_MANIFEST_SHA256,
      brokerVersion: 'local-vm-broker-v1',
      guestSha256: env.PRACTICE_LOCAL_VM_GUEST_SHA256,
      socketPath: env.PRACTICE_LOCAL_VM_SOCKET,
    }),
  );
}

export function matchesLocalVmConfiguration(
  context: LocalVmContext,
  config: LocalVmConfiguration,
) {
  return (
    [
      'provider',
      'image',
      'runnerVersion',
      'hostId',
      'kitManifestSha256',
      'brokerVersion',
      'guestSha256',
    ] as const
  ).every((key) => context[key] === config[key]);
}
