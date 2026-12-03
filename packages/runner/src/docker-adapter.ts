import type { CapsuleAdapter, CapsuleInput, CapsuleResult } from './index.js';
import type { DockerRuntimeIdentity } from './docker-prepared.js';
import { openDesktopEnvelope } from '../../../infra/runner/desktop-envelope.mjs';
import { capsulePacketSchema as packetSchema } from './remote-result.js';
import {
  cleanupDockerExecution,
  imageIdentity,
  runCapsule,
  type TimingObserver,
} from '../../../infra/runner/capsule.mjs';
import {
  measureTiming,
  observeDuration,
} from '../../../infra/runner/timing.mjs';

type PendingCase = {
  release(input?: CapsuleInput, afterSend?: () => void): void;
  result: Promise<CapsuleResult>;
};

function startEmptyCase(
  executionId: string,
  options: NonNullable<Parameters<typeof runCapsule>[1]>,
): PendingCase {
  let admit!: (value?: CapsuleInput) => void;
  let afterSend: (() => void) | undefined;
  const admission = new Promise<CapsuleInput | undefined>((resolve) => {
    admit = resolve;
  });
  const result = runCapsule(
    {
      executionId,
      async readInput() {
        const next = await admission;
        if (!next) throw new Error('Unused runner capsule retired');
        return next;
      },
    },
    { ...options, afterSend: () => afterSend?.() },
  );
  // Startup can fail before the preceding case returns to the orchestrator.
  void result.catch(() => {});
  return {
    release(input, sent) {
      afterSend = sent;
      admit(input);
    },
    result,
  };
}

export class DockerAdapter implements CapsuleAdapter {
  readonly provider = 'docker' as const;
  private image?: string;
  private readonly admittedImage?: string;
  private readonly observeTiming?: TimingObserver;
  private readonly runtime?: DockerRuntimeIdentity;
  private readonly beforeSend?: () => Promise<void>;
  private readonly deadlineMs?: number;
  private kernelBoundary?: string;
  private desktopEnvelope?: ReturnType<typeof openDesktopEnvelope>;
  private lookaheadExecutionId?: string;
  private pending?: PendingCase;
  private activeCase?: Promise<CapsuleResult>;
  private closing = false;
  constructor(
    options: {
      image?: string;
      observeTiming?: TimingObserver;
      runtime?: DockerRuntimeIdentity;
      beforeSend?: () => Promise<void>;
      deadlineMs?: number;
      expectedBoundary?: string;
    } = {},
  ) {
    if (
      options.image !== undefined &&
      !/^sha256:[a-f0-9]{64}$/.test(options.image)
    )
      throw new Error('Runner requires immutable local image ID');
    // The API may pin the immutable image already inspected during this
    // admission. This instance belongs to one execution; no cross-request TTL.
    this.admittedImage = options.image;
    this.observeTiming = options.observeTiming;
    this.runtime = options.runtime;
    this.beforeSend = options.beforeSend;
    this.deadlineMs = options.deadlineMs;
    this.kernelBoundary = options.expectedBoundary;
  }
  async execute(
    input: CapsuleInput,
    signal?: AbortSignal,
    hasNextSubmitCase = false,
  ) {
    if (
      hasNextSubmitCase &&
      process.platform === 'win32' &&
      process.env.ALUNZA_DESKTOP_ENVELOPE === '1' &&
      process.env.ALUNZA_DOCKER_LOOKAHEAD === '1' &&
      !this.runtime
    )
      this.lookaheadExecutionId ??= input.executionId;
    if (!this.lookaheadExecutionId)
      return this.executeCase(input, signal, false);
    if (this.lookaheadExecutionId !== input.executionId)
      throw new Error('Runner execution identity changed');
    if (this.activeCase || this.closing)
      throw new Error('A runner case is active or closing');
    this.activeCase = this.executeCase(input, signal, hasNextSubmitCase);
    try {
      return await this.activeCase;
    } finally {
      this.activeCase = undefined;
    }
  }
  private async executeCase(
    input: CapsuleInput,
    signal: AbortSignal | undefined,
    prefetch: boolean,
  ) {
    if (process.env.ALUNZA_DESKTOP_ENVELOPE === '1') {
      this.desktopEnvelope ??= openDesktopEnvelope();
    }
    const [image, desktopEnvelope] = await Promise.all([
      this.image ??
        measureTiming(
          this.observeTiming,
          'imageResolve',
          async () => this.admittedImage ?? imageIdentity(undefined, signal),
        ),
      this.desktopEnvelope,
    ]);
    this.image = image;
    const options = {
      desktopEnvelope,
      image,
      signal,
      observeTiming: this.observeTiming,
      runtime: this.runtime,
      beforeSend: this.beforeSend,
      deadlineMs: this.deadlineMs,
      expectedBoundary: this.kernelBoundary,
      ...(this.lookaheadExecutionId && { verifyAttemptOnClose: true }),
    };
    const current = this.pending;
    this.pending = undefined;
    const afterSend = prefetch
      ? () => {
          if (!this.closing && !signal?.aborted)
            this.pending = startEmptyCase(input.executionId, options);
        }
      : undefined;
    current?.release(input, afterSend);
    const response = await (current?.result ??
      runCapsule(input, { ...options, afterSend }));
    // One adapter belongs to one attempt. Bind every cold case to the same
    // observed executor envelope, including fallback after a prepared pair.
    this.kernelBoundary ??= response.kernelBoundary;
    if (this.observeTiming) {
      observeDuration(
        this.observeTiming,
        'hostStartAttach',
        response.programWallMs,
      );
      if (response.containerWallMs !== null)
        observeDuration(
          this.observeTiming,
          'containerWall',
          response.containerWallMs,
        );
      const parsed = packetSchema.safeParse(response.packet);
      if (parsed.success)
        observeDuration(
          this.observeTiming,
          'supervisor',
          parsed.data.runtimeMs,
        );
    }
    return response;
  }
  async close() {
    this.closing = true;
    try {
      await this.activeCase?.catch(() => {});
      if (this.pending) {
        // Let a healthy create return its identity even on early termination.
        // The unused bridge sees EOF on retirement, never a student payload.
        this.pending.release();
        await this.pending.result.catch(() => {});
        this.pending = undefined;
      }
      if (this.lookaheadExecutionId) {
        const cleanup = await cleanupDockerExecution(this.lookaheadExecutionId);
        if (!cleanup.cleanupVerified)
          throw new Error('Runner execution cleanup unconfirmed');
      }
    } finally {
      const envelope = await this.desktopEnvelope;
      if (envelope) await envelope.close();
    }
  }
}
