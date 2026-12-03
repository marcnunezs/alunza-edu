import { createHash } from 'node:crypto';
import { open, readFile } from 'node:fs/promises';
import { pathToFileURL } from 'node:url';
import { parseArgs } from 'node:util';
import { z } from 'zod';
import {
  canonicalHash,
  validateCandidate,
} from '../tests/integration/linux-vm-api.mjs';

// Canonical SHA-256 of the seven candidate pins in the physical browser-03 protocol.
const candidateDigest =
  '079a5cc3ffa22e95fefa34b8c5adc44e0cc707adedbb11836c2dd1c852a0983f';
const sha256 = (bytes) => createHash('sha256').update(bytes).digest('hex');
const label = z
  .string()
  .trim()
  .min(1)
  .max(256)
  .regex(/^[\p{L}\p{N}_:@+./ -]+$/u);
const detail = z.string().trim().min(1).max(512);
const pending = (schema) => schema.nullable().default(null);
const estimate = z.strictObject({
  currency: pending(z.string().regex(/^[A-Z]{3}$/)),
  maximumMinorUnits: pending(z.int().nonnegative()),
  maximumDurationSeconds: pending(z.int().positive()),
});
const target = z.strictObject({
  operator: pending(label),
  region: pending(label),
  computeProfile: pending(label),
  privateServiceIdentity: pending(label),
  privateTransport: pending(detail),
  independentGuardianIdentity: pending(label),
  retirementMechanism: pending(detail),
  inventoryScope: pending(label),
  capabilityDossierSha256: pending(z.string().regex(/^[a-f0-9]{64}$/)),
  estimate: pending(estimate),
});
const targetDraftSchema = z.strictObject({
  dossier: z.string().regex(/^docs\/work\/[A-Za-z0-9][A-Za-z0-9_-]*\.md$/),
  target,
});

const planSchema = z.strictObject({
  schemaVersion: z.literal(1),
  environment: z.literal('preproduction'),
  admissionsEnabled: z.literal(false),
  candidate: z.unknown(),
  guest: z.strictObject({
    freshVmPerAdmission: z.literal(true),
    vcpus: z.literal(1),
    memoryMiB: z.literal(2048),
    studentGroupMemoryMiB: z.literal(128),
    swapBytes: z.literal(0),
    totalExecutionMs: z.literal(3000),
    combinedOutputBytes: z.literal(65536),
    network: z.literal(false),
  }),
  lifecycle: z.strictObject({
    normalMs: z.literal(30000),
    cleanupMs: z.literal(40000),
    externalTtlMs: z.literal(60000),
    privateAuthenticatedTransport: z.literal(true),
    recoveryBeforeDispatch: z.literal(true),
    replayWithoutRedispatch: z.literal(true),
    releaseSlotOnlyAfterRetirementProof: z.literal(true),
  }),
  measurement: z.strictObject({
    origin: z.literal('CL'),
    samplesPerModePerProfile: z.int().min(50),
    concurrency: z.literal(4),
    includeColdAndWarm: z.literal(true),
    includeQueueAndCleanup: z.literal(true),
    targetP95MsExclusive: z.literal(5000),
  }),
  target: target.nullable(),
});

async function readSmallFile(path) {
  const file = await open(path, 'r');
  try {
    const stat = await file.stat();
    if (!stat.isFile() || stat.size === 0 || stat.size > 1048576)
      throw new Error('FILE_REJECTED');
    const buffer = Buffer.alloc(stat.size + 1);
    let length = 0;
    while (length < buffer.length) {
      const { bytesRead } = await file.read(
        buffer,
        length,
        buffer.length - length,
      );
      if (bytesRead === 0) break;
      length += bytesRead;
    }
    if (length !== stat.size) throw new Error('FILE_CHANGED');
    return buffer.subarray(0, length);
  } finally {
    await file.close();
  }
}

export async function inspectLinuxVmPlan(
  plan,
  { kitManifest, targetDossier, targetDraft } = {},
) {
  if (targetDraft !== undefined) {
    if (plan?.target !== null) throw new Error('TARGET_ALREADY_DEFINED');
    const draft = targetDraftSchema.safeParse(targetDraft);
    if (!draft.success) throw new Error('INVALID_TARGET_DRAFT');
    plan = { ...plan, target: draft.data.target };
    targetDossier ??= new URL('../' + draft.data.dossier, import.meta.url);
  }
  const parsed = planSchema.safeParse(plan);
  if (!parsed.success) {
    const paths = parsed.error.issues.map(
      (issue) => issue.path.join('.') || 'plan',
    );
    throw new Error('INVALID_PLAN ' + paths.join(', '));
  }
  const { candidate, target: destination } = parsed.data;
  validateCandidate(candidate);
  if (canonicalHash(candidate) !== candidateDigest)
    throw new Error('CANDIDATE_MISMATCH');
  for (const [name, expected] of [
    ['broker.py', candidate.brokerSha256],
    ['guest.cjs', candidate.guestSha256],
  ]) {
    const bytes = await readFile(
      new URL('../infra/runner/linux-vm/' + name, import.meta.url),
    );
    if (sha256(bytes) !== expected) throw new Error('SOURCE_MISMATCH ' + name);
  }
  if (
    kitManifest &&
    sha256(await readSmallFile(kitManifest)) !== candidate.kitManifestSha256
  )
    throw new Error('KIT_MANIFEST_MISMATCH');
  if (targetDossier && !destination) throw new Error('TARGET_DOSSIER_MISMATCH');
  const verifyDossier = Boolean(
    targetDossier && destination?.capabilityDossierSha256,
  );
  if (
    verifyDossier &&
    sha256(await readSmallFile(targetDossier)) !==
      destination.capabilityDossierSha256
  )
    throw new Error('TARGET_DOSSIER_MISMATCH');

  const missing = [];
  if (!destination) {
    missing.push('TARGET_DETAILS');
  } else {
    for (const [name, value] of Object.entries(destination)) {
      if (name !== 'estimate' && value === null) missing.push('target.' + name);
    }
    for (const name of Object.keys(estimate.shape)) {
      if (destination.estimate?.[name] == null)
        missing.push('target.estimate.' + name);
    }
  }
  if (!targetDossier) missing.push('TARGET_DOSSIER');
  if (!kitManifest) missing.push('KIT_MANIFEST');
  return {
    status: missing.length ? 'INCOMPLETE_PLAN' : 'READY_FOR_TECHNICAL_REVIEW',
    planSha256: canonicalHash(parsed.data),
    candidateSha256: candidateDigest,
    brokerAndGuestVerified: true,
    kitManifestVerified: Boolean(kitManifest),
    targetDossierDigestVerified: verifyDossier,
    missing,
    remoteGates: 'UNMEASURED',
    admissionsEnabled: false,
  };
}

if (
  process.argv[1] &&
  import.meta.url === pathToFileURL(process.argv[1]).href
) {
  try {
    const { values } = parseArgs({
      options: {
        plan: { type: 'string' },
        'kit-manifest': { type: 'string' },
        'target-dossier': { type: 'string' },
        'target-draft': { type: 'string' },
      },
    });
    if (!values.plan) throw new Error('PLAN_REQUIRED');
    const report = await inspectLinuxVmPlan(
      JSON.parse(await readSmallFile(values.plan)),
      {
        kitManifest: values['kit-manifest'],
        targetDossier: values['target-dossier'],
        targetDraft: values['target-draft']
          ? JSON.parse(await readSmallFile(values['target-draft']))
          : undefined,
      },
    );
    console.log(JSON.stringify(report, null, 2));
    process.exitCode = report.missing.length ? 2 : 0;
  } catch (error) {
    // JSON parser and OS errors can include the supplied contents or private paths.
    const message = error.message;
    const safe =
      /^(PLAN_REQUIRED|INVALID_PLAN(?: [\w., ]+)?|INVALID_TARGET_DRAFT|TARGET_ALREADY_DEFINED|CANDIDATE_PINS_REQUIRED|CANDIDATE_MISMATCH|SOURCE_MISMATCH (broker\.py|guest\.cjs)|KIT_MANIFEST_MISMATCH|TARGET_DOSSIER_MISMATCH|FILE_REJECTED|FILE_CHANGED)$/.test(
        message,
      );
    console.error(safe ? message : 'PLAN_READ_FAILED');
    process.exitCode = 1;
  }
}
