import { Inject, Injectable, Optional } from '@nestjs/common';
import { createHash } from 'node:crypto';
import type { OnModuleDestroy, OnModuleInit } from '@nestjs/common';
import {
  AiBoundaryError,
  HelpBoundaryError,
  buildHelpInput,
  buildHelpQuery,
  validatePreparedHelpInput,
  validateHelpCandidate,
  validateHelpVerification,
  helpOutputRejectionReasonSchema,
  validateVectors,
  HELP_QUERY_VERSION,
  HELP_LIMITS,
} from '@alunza/ai';
import type {
  PreparedHelpInput,
  HelpUsage,
  AiSettlementObserver,
} from '@alunza/ai';
import type { RagHelp } from '@alunza/contracts';
import { APP_CONFIG } from '../config';
import type { AppConfig } from '../config';
import { HELP_PROVIDER_FACTORY } from './help.ports';
import type { HelpProviderFactory, HelpProviders } from './help.ports';
import { HelpRepository } from './help.repository';
import type { HelpJob, HelpPhase } from './help.types';
import { EvaluationGateway } from '../evaluation/evaluation.gateway';
import { EvaluationCallError } from '../evaluation/evaluation.types';
import type { EvaluationCallSpec } from '../evaluation/evaluation.types';
import { evaluationProviderProfile } from '../evaluation-profiles';

// A database response may be lost after commit. Never convert that uncertainty
// into a new provider dispatch or overwrite the durable checkpoint with a guess.
class CheckpointUncertain extends Error {}
type ContentRejection = { phase: 'GENERATION' | 'REVIEW'; reason: string };
type Answer =
  | { candidate: RagHelp; verification: string }
  | { failure: string; rejection?: ContentRejection };

// Only a known rejection of an actual answer is a reason to generate again.
// The database independently checks the checkpoint, scope, deadline and budget.
const rejectedGeneration = new Set([
  'PRESCRIBED_EDIT',
  'UNADAPTED_RESPONSE',
  'SCHEMA_INVALID',
  'JSON_INVALID',
  'TEXT_INVALID',
  'DIAGNOSIS_MISMATCH',
  'REFERENCES_DUPLICATE',
  'REFERENCE_NOT_ALLOWED',
  'KIND_MISMATCH',
  'CONTENT_INVALID',
  'BYTE_LIMIT_EXCEEDED',
  'TOKEN_LIMIT_EXCEEDED',
]);
const rejectedReview = new Set([
  'UNSUPPORTED_CLAIM',
  'DIAGNOSIS_CONTRADICTION',
  'UNADAPTED_RESPONSE',
  'INVALID_HINT_LEVEL',
  'SOLUTION_DISCLOSURE',
  'INVALID_REFERENCE',
]);

@Injectable()
export class HelpWorker implements OnModuleInit, OnModuleDestroy {
  private stopped = false;
  private timer?: NodeJS.Timeout;
  private readonly running = new Set<Promise<void>>();
  constructor(
    private readonly repository: HelpRepository,
    @Inject(HELP_PROVIDER_FACTORY)
    private readonly factory: HelpProviderFactory,
    @Inject(APP_CONFIG) private readonly config: AppConfig,
    @Optional() private readonly evaluation?: EvaluationGateway,
  ) {}
  onModuleInit() {
    if (this.config.helpWorkerEnabled) this.schedule();
  }
  private schedule(delay = 500) {
    if (
      this.stopped ||
      this.timer ||
      this.running.size >= this.config.helpWorkerConcurrency
    )
      return;
    this.timer = setTimeout(() => {
      this.timer = undefined;
      let claimed = false;
      const task = this.tick(() => {
        claimed = true;
        // A claimed row has its own fenced lease. Only then look for another
        // one, so an empty queue still costs one poll per interval.
        this.schedule(0);
      })
        .catch(() => undefined)
        .finally(() => {
          this.running.delete(task);
          this.schedule(claimed ? 0 : 500);
        });
      this.running.add(task);
    }, delay);
    this.timer.unref();
  }
  async onModuleDestroy() {
    this.stopped = true;
    clearTimeout(this.timer);
    await Promise.allSettled(this.running);
  }
  private async checkpoint<T>(operation: () => Promise<T>): Promise<T> {
    try {
      return await operation();
    } catch (error) {
      if (error instanceof HelpBoundaryError) throw error;
      throw new CheckpointUncertain();
    }
  }
  private async call<T extends { usage?: HelpUsage }>(
    job: HelpJob,
    phase: HelpPhase,
    invoke: (observer?: AiSettlementObserver) => Promise<T>,
    signal: AbortSignal,
    specification: Omit<EvaluationCallSpec, 'owner' | 'phase' | 'logicalKey'>,
    round: 1 | 2 = 1,
  ): Promise<T> {
    signal.throwIfAborted();
    const call = await this.checkpoint(() =>
      this.repository.beginCall(job, phase, round),
    );
    if (call.state === 'STOP') throw new CheckpointUncertain();
    if (call.state === 'COMPLETED') {
      const saved = call.result;
      if (saved && typeof saved === 'object' && 'failure' in saved) {
        if (saved.failure === 'INVALID_OUTPUT') {
          const reason = helpOutputRejectionReasonSchema.safeParse(
            'rejectionReason' in saved ? saved.rejectionReason : undefined,
          );
          throw new HelpBoundaryError('INVALID_OUTPUT', undefined, reason.data);
        }
        throw new HelpBoundaryError('PROVIDER_UNAVAILABLE');
      }
      return saved as T;
    }
    let result: T;
    let onAbort: (() => void) | undefined;
    try {
      const aborted = new Promise<never>((_resolve, reject) => {
        onAbort = () => reject(new HelpBoundaryError('CANCELLED'));
        signal.addEventListener('abort', onAbort, { once: true });
        if (signal.aborted) onAbort();
      });
      const dispatched = this.evaluation
        ? this.evaluation.execute(
            {
              ...specification,
              owner: { kind: 'HELP', id: job.id, token: job.token },
              phase,
              logicalKey: round === 1 ? phase : `${phase}:content-retry`,
            },
            invoke,
          )
        : invoke();
      result = await Promise.race([dispatched, aborted]);
    } catch (error) {
      if (
        error instanceof EvaluationCallError &&
        error.code === 'CALL_UNCERTAIN'
      )
        throw new CheckpointUncertain();
      if (
        error instanceof HelpBoundaryError &&
        (error.usage ||
          (error.code === 'INVALID_OUTPUT' && error.rejectionReason)) &&
        !signal.aborted
      ) {
        const observed = error;
        const reason = helpOutputRejectionReasonSchema.safeParse(
          observed.rejectionReason,
        );
        if (
          !(await this.checkpoint(() =>
            this.repository.completeCall(
              job,
              phase,
              {
                failure: observed.code,
                usage: observed.usage,
                ...(observed.code === 'INVALID_OUTPUT' && reason.success
                  ? { rejectionReason: reason.data }
                  : {}),
              },
              observed.usage,
              round,
            ),
          ))
        )
          throw new CheckpointUncertain();
      }
      if (
        error instanceof HelpBoundaryError ||
        error instanceof AiBoundaryError
      )
        throw error;
      throw new HelpBoundaryError('PROVIDER_UNAVAILABLE');
    } finally {
      if (onAbort) signal.removeEventListener('abort', onAbort);
    }
    signal.throwIfAborted();
    if (
      !(await this.checkpoint(() =>
        this.repository.completeCall(job, phase, result, result.usage, round),
      ))
    )
      throw new CheckpointUncertain();
    return result;
  }
  private async generateAndReview(
    job: HelpJob,
    prepared: PreparedHelpInput,
    providers: HelpProviders,
    signal: AbortSignal,
    round: 1 | 2,
  ): Promise<Answer> {
    let candidate: RagHelp;
    try {
      const generated = await this.call(
        job,
        'GENERATION',
        async (observer) => {
          const answer = await providers.generation.generate(
            prepared,
            signal,
            observer,
          );
          try {
            validateHelpCandidate(prepared, answer.candidate);
          } catch (error) {
            if (error instanceof HelpBoundaryError)
              throw new HelpBoundaryError(
                error.code,
                answer.usage,
                error.rejectionReason,
              );
            throw error;
          }
          return answer;
        },
        signal,
        {
          inputHash: prepared.contextHash,
          configuration: evaluationProviderProfile(this.config, 'GENERATION', {
            id: providers.configurationId,
            model: 'test-fixture-only',
          }),
          reservedInputTokens: HELP_LIMITS.callInputTokens,
          maxOutputTokens: HELP_LIMITS.generationOutputTokens,
        },
        round,
      );
      candidate = validateHelpCandidate(prepared, generated.candidate);
    } catch (error) {
      if (
        error instanceof HelpBoundaryError &&
        error.code === 'INVALID_OUTPUT' &&
        error.rejectionReason &&
        rejectedGeneration.has(error.rejectionReason)
      )
        return {
          failure: error.code,
          rejection: { phase: 'GENERATION', reason: error.rejectionReason },
        };
      throw error;
    }
    if (candidate.status !== 'SUPPORTED') return { failure: candidate.status };
    const reviewed = await this.call(
      job,
      'REVIEW',
      (observer) =>
        providers.verification.verify(prepared, candidate, signal, observer),
      signal,
      {
        inputHash: createHash('sha256')
          .update(
            JSON.stringify({ contextHash: prepared.contextHash, candidate }),
          )
          .digest('hex'),
        configuration: evaluationProviderProfile(this.config, 'REVIEW', {
          id: providers.configurationId,
          model: 'test-fixture-only',
        }),
        reservedInputTokens: HELP_LIMITS.callInputTokens,
        maxOutputTokens: HELP_LIMITS.verificationOutputTokens,
      },
      round,
    );
    const verdict = validateHelpVerification(
      prepared,
      candidate,
      reviewed.verification,
    );
    if (verdict.verdict === 'ACCEPT')
      return { candidate, verification: verdict.reason };
    if (verdict.verdict === 'NO_EVIDENCE') return { failure: 'NO_EVIDENCE' };
    if (rejectedReview.has(verdict.reason))
      return {
        failure: verdict.reason,
        rejection: { phase: 'REVIEW', reason: verdict.reason },
      };
    return { failure: verdict.reason };
  }
  async tick(onClaim?: () => void) {
    const job = await this.repository.claim();
    if (!job) return;
    onClaim?.();
    const controller = new AbortController();
    const remaining = Date.parse(job.deadlineAt) - Date.now();
    if (remaining <= 0) return; // The next claim persists the deadline fallback.
    const timeout = setTimeout(() => controller.abort(), remaining);
    let renewal: Promise<void> | undefined;
    let leaseLost = false;
    const relinquish = () => {
      leaseLost = true;
      controller.abort();
    };
    const heartbeat = setInterval(() => {
      if (renewal || leaseLost) return;
      renewal = this.repository
        .renew(job)
        .then(async (valid) => {
          if (
            !valid ||
            (this.evaluation &&
              !(await this.evaluation.canContinue({
                kind: 'HELP',
                id: job.id,
                token: job.token,
              })))
          )
            relinquish();
        })
        .catch(relinquish)
        .finally(() => {
          renewal = undefined;
        });
    }, 3000);
    heartbeat.unref();
    try {
      const snapshot = await this.checkpoint(() =>
        this.repository.context(job),
      );
      if (!snapshot) return;
      if (snapshot.context.infrastructureStatus === 'FAILED') {
        await this.checkpoint(() =>
          this.repository.finish(
            job,
            {
              diagnosis_code: snapshot.context.diagnosisCode,
              explanation:
                'La ejecución no pudo evaluarse por una falla del servicio. No hay información técnica suficiente para atribuir un error a tu solución.',
              hint: '',
              source_refs: [],
              status: 'NO_EVIDENCE',
            },
            { reason: 'INFRASTRUCTURE_FAILURE', deterministic: true },
          ),
        );
        return;
      }
      const providers = await this.factory();
      if (!providers) throw new HelpBoundaryError('CONFIGURATION_MISSING');
      const profile = {
        configurationId: providers.configurationId,
        configurationFingerprint: providers.configurationFingerprint,
        embeddingConfiguration: providers.embeddings.configuration,
        policyVersion: providers.evidence.version,
        queryVersion: HELP_QUERY_VERSION,
      };
      if (
        !(await this.checkpoint(() =>
          this.repository.configurationMatches(job, profile),
        ))
      )
        throw new HelpBoundaryError('INVALID_CONFIGURATION');
      let input: PreparedHelpInput | null = await this.checkpoint(() =>
        this.repository.getInput(job),
      );
      if (!input) {
        const query = buildHelpQuery(snapshot.context);
        const queryHash = createHash('sha256').update(query).digest('hex');
        const receipt = await this.call(
          job,
          'EMBEDDING',
          async (observer) => {
            const vectors = await providers.embeddings.embed(
              [query],
              controller.signal,
              observer,
            );
            validateVectors(
              vectors,
              1,
              providers.embeddings.configuration.dimensions,
            );
            return {
              vectors,
              configuration: providers.embeddings.configuration,
              queryVersion: HELP_QUERY_VERSION,
              queryHash,
              usage: providers.embeddings.lastUsage,
            };
          },
          controller.signal,
          {
            inputHash: queryHash,
            configuration: evaluationProviderProfile(
              this.config,
              'EMBEDDING',
              providers.embeddings.configuration,
            ),
            reservedInputTokens: HELP_LIMITS.queryTokens,
            maxOutputTokens: 0,
          },
        );
        const expected = providers.embeddings.configuration;
        if (
          receipt.queryVersion !== HELP_QUERY_VERSION ||
          receipt.queryHash !== queryHash ||
          receipt.configuration?.id !== expected.id ||
          receipt.configuration?.model !== expected.model ||
          receipt.configuration?.dimensions !== expected.dimensions
        )
          throw new HelpBoundaryError('INVALID_CONFIGURATION');
        validateVectors(receipt.vectors, 1, expected.dimensions);
        const vector = receipt.vectors[0];
        if (!vector) throw new HelpBoundaryError('INVALID_OUTPUT');
        const chunks = await this.checkpoint(() =>
          this.repository.retrieve(job, vector, expected),
        );
        if (chunks === null) return;
        const selected = providers.evidence.select(chunks, snapshot.context);
        if (selected.reason !== 'SUPPORTED' || !selected.chunks.length) {
          await this.checkpoint(() =>
            this.repository.finish(
              job,
              {
                diagnosis_code: snapshot.context.diagnosisCode,
                explanation:
                  'No se encontró evidencia pertinente y suficiente en los materiales autorizados para explicar este resultado.',
                hint: '',
                source_refs: [],
                status: 'NO_EVIDENCE',
              },
              {
                reason: selected.reason,
                policyVersion: providers.evidence.version,
              },
            ),
          );
          return;
        }
        // A policy may filter or rank, but cannot substitute provider context.
        if (selected.chunks.some((chunk) => !chunks.includes(chunk)))
          throw new HelpBoundaryError('INVALID_CONTEXT');
        const prepared = buildHelpInput(
          {
            context: snapshot.context,
            kind: job.kind,
            hintLevel: job.hintLevel,
            chunks: selected.chunks,
          },
          providers.tokenizer,
        );
        input = await this.checkpoint(() =>
          this.repository.prepareInput(job, prepared, profile),
        );
        if (!input) return;
      }
      input = validatePreparedHelpInput(input);
      if (
        input.context.attemptId !== job.attemptId ||
        input.kind !== job.kind ||
        input.hintLevel !== job.hintLevel ||
        input.tokenizer !== providers.tokenizer
      )
        throw new HelpBoundaryError('INVALID_CONTEXT');
      const prepared = input;
      let answer = await this.generateAndReview(
        job,
        prepared,
        providers,
        controller.signal,
        1,
      );
      if ('failure' in answer && answer.rejection) {
        const { phase, reason } = answer.rejection;
        controller.signal.throwIfAborted();
        if (!(await this.checkpoint(() => this.repository.revalidate(job))))
          return;
        if (
          await this.checkpoint(() =>
            this.repository.authorizeContentRetry(job, phase, reason),
          )
        )
          answer = await this.generateAndReview(
            job,
            prepared,
            providers,
            controller.signal,
            2,
          );
      }
      if ('failure' in answer) {
        const { failure } = answer;
        await this.checkpoint(() => this.repository.fail(job, failure));
        return;
      }
      const { candidate, verification } = answer;
      controller.signal.throwIfAborted();
      if (!(await this.checkpoint(() => this.repository.revalidate(job))))
        return;
      if (
        this.evaluation &&
        !(await this.checkpoint(() =>
          this.evaluation!.canContinue({
            kind: 'HELP',
            id: job.id,
            token: job.token,
          }),
        ))
      )
        return;
      await this.checkpoint(() =>
        this.repository.finish(job, candidate, {
          contextHash: prepared.contextHash,
          promptVersion: prepared.promptVersion,
          schemaVersion: prepared.schemaVersion,
          policyVersion: providers.evidence.version,
          configurationId: providers.configurationId,
          verification,
        }),
      );
    } catch (error) {
      if (leaseLost || error instanceof CheckpointUncertain) return;
      const code = controller.signal.aborted
        ? 'DEADLINE_EXCEEDED'
        : error instanceof HelpBoundaryError
          ? error.code
          : error instanceof AiBoundaryError
            ? error.reason
            : 'PROCESSING_FAILED';
      try {
        await this.repository.fail(job, code);
      } catch {
        /* Durable claim reconciles expiry. */
      }
    } finally {
      clearTimeout(timeout);
      clearInterval(heartbeat);
      await renewal;
    }
  }
}
