import type { TimingObserver } from './timing.mjs';
import type {
  DockerRuntimeConfig,
  DockerRuntimeIdentity,
} from '../../packages/runner/src/docker-prepared.js';
export type { TimingEvent, TimingObserver } from './timing.mjs';

export const OWNER_LABEL: string;
export const IMAGE_TAG: string;
export const RUNNER_PREFIX: string;
export function command(
  args: string[],
  options?: {
    input?: string;
    timeoutMs?: number;
    maxBytes?: number;
    signal?: AbortSignal;
    dockerHost?: string;
    apiVersion?: string;
  },
): Promise<{
  code: number | null;
  stdout: string;
  stderr: string;
  stopped: boolean;
}>;
export function imageIdentity(
  image?: string,
  signal?: AbortSignal,
): Promise<string>;
type CapsuleInput = import('../../packages/runner/src/index.js').CapsuleInput;
export function runCapsule(
  input:
    CapsuleInput | { executionId: string; readInput(): Promise<CapsuleInput> },
  options?: {
    image?: string;
    signal?: AbortSignal;
    observeTiming?: TimingObserver;
    runtime?: DockerRuntimeIdentity;
    expectedBoundary?: string;
    desktopEnvelope?: import('./desktop-envelope.mjs').DesktopEnvelope;
    verifyAttemptOnClose?: boolean;
    afterSend?: () => void;
    beforeSend?: () => Promise<void>;
    deadlineMs?: number;
    probe?:
      | 'identity'
      | 'memory'
      | 'descendant-memory'
      | 'processes'
      | 'network'
      | 'permissions';
  },
): Promise<{
  packet: unknown;
  exitCode: number | null;
  oomKilled: boolean;
  timedOut: boolean;
  cancelled: boolean;
  cleanupVerified: boolean;
  programWallMs: number;
  containerWallMs: number | null;
  lifecycleMs: number;
  image: string;
  kernelBoundary?: string;
}>;
export function collectExpired(
  signal?: AbortSignal,
  observation?: { nowMs: number; containerIds: string[] },
): Promise<number>;
export function sweepExpiredDockerExecutions(
  signal?: AbortSignal,
): Promise<{ cleanupVerified: boolean; removed: number }>;
export function getDockerAvailability(
  signal?: AbortSignal,
): Promise<{ available: boolean; image: string | null }>;
export function inspectConfiguredDocker(
  config: DockerRuntimeConfig,
  signal?: AbortSignal,
): Promise<{
  available: boolean;
  image: string | null;
  runtime: DockerRuntimeIdentity | null;
}>;
export function getDockerEngineId(signal?: AbortSignal): Promise<string>;
export function cleanupDockerExecution(
  executionId: string,
  signal?: AbortSignal,
): Promise<{ cleanupVerified: boolean; removed: number }>;
