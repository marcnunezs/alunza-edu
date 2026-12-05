import { randomUUID } from 'node:crypto';
import {
  cp,
  mkdir,
  readFile,
  realpath,
  stat,
  writeFile,
} from 'node:fs/promises';
import { join, resolve } from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import { parseArgs } from 'node:util';
import { pathToFileURL } from 'node:url';
import {
  apiEnvironment,
  down,
  readState,
  root,
  run,
  portAvailable,
} from './local.mjs';
import {
  localAiContext as ctx,
  prepareEvaluationEnvironment,
} from './evaluation-environment.mjs';
import {
  candidateFingerprint,
  assertEvaluationReady,
} from './evaluation-manifest.mjs';
import { authorizeEvaluation } from './evaluation-cli.mjs';
import { prepareEvaluation } from './evaluation-prepare.mjs';
import { runEvaluation } from './evaluation-run.mjs';
import {
  EvaluationClient,
  EvaluationJournal,
  EvaluationSessions,
  privateJson,
} from './evaluation-client.mjs';
import { createEvaluationBrowserDriver } from './evaluation-browser-driver.mjs';
import { checkDeliveryInChrome } from './local-ai-browser.mjs';
import { localAiPlan, verifyRetailRates } from './local-ai-plan.mjs';
import { nodeService } from './test-environment.mjs';

const readJson = async (file) => JSON.parse(await readFile(file, 'utf8'));
const runs = join(root, '.local', 'eval-runs');
async function exists(file) {
  try {
    await realpath(file);
    return true;
  } catch (error) {
    if (error.code === 'ENOENT') return false;
    throw error;
  }
}
const publicKeys = new Set([
  'AI_AZURE_BASE_URL',
  'AI_AUTH_MODE',
  'AI_EMBEDDING_DEPLOYMENT',
  'AI_EMBEDDING_MODEL',
  'AI_EMBEDDING_DIMENSIONS',
  'AI_CONFIGURATION_ID',
  'AI_GENERATION_DEPLOYMENT',
  'AI_GENERATION_MODEL',
  'AI_VERIFICATION_DEPLOYMENT',
  'AI_VERIFICATION_MODEL',
  'AI_GENERATION_CONFIGURATION_ID',
  'AI_GENERATION_TOKENIZER',
]);
export async function readLocalAzureDescriptor(path) {
  const provider = await readJson(resolve(path));
  if (
    Object.keys(provider).length !== publicKeys.size ||
    Object.keys(provider).some(
      (k) => !publicKeys.has(k) || typeof provider[k] !== 'string',
    )
  )
    throw new Error('LOCAL_AI_INVALID_PUBLIC_DESCRIPTOR');
  return provider;
}
export async function readLocalAzureCredential(path) {
  const value = await readJson(resolve(path)).catch(() => {
    throw new Error('LOCAL_AI_CREDENTIAL_FILE_UNREADABLE');
  });
  if (
    !value ||
    typeof value !== 'object' ||
    Object.keys(value).length !== 1 ||
    typeof value.AI_AZURE_API_KEY !== 'string' ||
    !value.AI_AZURE_API_KEY
  )
    throw new Error('LOCAL_AI_CREDENTIAL_FORMAT');
  return value;
}
export async function localAiMain(args) {
  const [action, ...rest] = args;
  const { values } = parseArgs({
    args: rest,
    options: {
      run: { type: 'string' },
      'public-env': { type: 'string' },
      credentials: { type: 'string' },
      'approval-ref': { type: 'string' },
      'approved-by': { type: 'string' },
      'expires-at': { type: 'string' },
      'max-usd': { type: 'string' },
      latency: { type: 'boolean' },
      'latency-profile': { type: 'string' },
      'calibration-protocol': { type: 'string' },
      'reuse-clean-from': { type: 'string' },
    },
  });
  if (action === 'environment') return prepareEvaluationEnvironment(ctx);
  if (action === 'stop-environment') {
    await down(ctx);
    return { status: 'STOPPED', project: ctx.projectId };
  }
  if (!['prepare', 'run', 'report', 'serve', 'close'].includes(action))
    throw new Error('LOCAL_AI_INVALID_COMMAND');
  const runId = values.run ?? (action === 'prepare' ? randomUUID() : '');
  const reuseCleanFrom = values['reuse-clean-from'];
  const onlyProfile = values['latency-profile'];
  const protocol = values['calibration-protocol'];
  if (
    protocol !== undefined &&
    (action !== 'prepare' || protocol !== 'five-per-training-example-1')
  )
    throw new Error('LOCAL_AI_INVALID_CALIBRATION_PROTOCOL');
  if (
    onlyProfile !== undefined &&
    (action !== 'prepare' ||
      !values.latency ||
      !['serial', 'concurrent'].includes(onlyProfile))
  )
    throw new Error('LOCAL_AI_INVALID_LATENCY_PROFILE');
  if (
    reuseCleanFrom !== undefined &&
    (action !== 'prepare' ||
      !values.latency ||
      !/^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/i.test(
        reuseCleanFrom,
      ) ||
      reuseCleanFrom === runId)
  )
    throw new Error('LOCAL_AI_INVALID_REUSE_RUN');
  if (
    !/^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/i.test(
      runId,
    )
  )
    throw new Error('LOCAL_AI_RUN_ID_REQUIRED');
  const directory = join(runs, 'local-ai-' + runId);
  if (action === 'prepare')
    await mkdir(directory, { recursive: true, mode: 0o700 });
  if (resolve(await realpath(directory)) !== directory)
    throw new Error('LOCAL_AI_RUN_PATH_INVALID');
  const summaryFile = join(directory, 'local-ai-summary.json');
  if (action === 'report') {
    const observed = await readJson(summaryFile);
    const reportFile = join(directory, 'report.json');
    if (await exists(reportFile)) {
      const report = await readJson(reportFile);
      observed.latency = report.profiles.map((profile) => ({
        profile: profile.name,
        expected: profile.expected,
        supported: profile.success,
        degraded: profile.fallbacks,
        visibleSamples: profile.browserObservedCount,
        completeBrowserCampaign: profile.browserCampaignComplete ?? null,
        visibleP95Ms: profile.browserP95Ms,
        targetMs: profile.latencyTargetMs,
        status: profile.documentaryTargetStatus,
      }));
    }
    return observed;
  }
  if (!values['public-env']) throw new Error('LOCAL_AI_PUBLIC_ENV_REQUIRED');
  const provider = await readLocalAzureDescriptor(values['public-env']);
  const state = await readState(ctx),
    planFile = join(directory, 'plan.json');
  const lock = new EvaluationJournal(join(directory, 'controller'), {});
  await lock.lock();
  let api, web, browser, client;
  function publicEnv() {
    return {
      NEXT_PUBLIC_API_BASE_URL: ctx.apiUrl,
      NEXT_PUBLIC_SUPABASE_URL: state.authUrl,
      NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY: state.publishableKey,
      NEXT_TELEMETRY_DISABLED: '1',
    };
  }
  let plan, prepared;
  async function startAPI(extra = {}) {
    if (api) await api.stop();
    if (
      !(await portAvailable(ctx.apiPort)) ||
      !(await portAvailable(ctx.operationsPort))
    )
      throw new Error('LOCAL_AI_API_PORT_IN_USE');
    api = nodeService([join(root, 'apps/api/dist/main.js')], {
      ...apiEnvironment(ctx, state),
      EVALUATION_ENABLED: 'true',
      EVALUATION_OPERATIONS_PORT: String(ctx.operationsPort),
      ...extra,
    });
    await api.start(ctx.apiUrl + '/health/ready');
  }
  async function startWeb() {
    if (!(await portAvailable(ctx.webPort)))
      throw new Error('LOCAL_AI_WEB_PORT_IN_USE');
    const next = join(root, 'node_modules/next/dist/bin/next'),
      cwd = join(root, '.local', 'local-ai-web-' + runId);
    if (!(await exists(join(cwd, '.next/BUILD_ID')))) {
      // Next generates its route declarations and adjusts tsconfig during build.
      // Work in this run's private copy, at the same depth as apps/web.
      await mkdir(cwd, { recursive: true, mode: 0o700 });
      if (resolve(await realpath(cwd)) !== cwd)
        throw new Error('LOCAL_AI_WEB_PATH_INVALID');
      for (const entry of [
        'src',
        'config',
        'package.json',
        'tsconfig.json',
        'postcss.config.mjs',
      ]) {
        await cp(join(root, 'apps/web', entry), join(cwd, entry), {
          recursive: true,
        });
      }
      // The local server uses the installed workspaces. A standalone export
      // would copy another deployment bundle and can scan the complete checkout.
      await cp(
        join(root, 'apps/web/next.config.mjs'),
        join(cwd, 'next.local-base.mjs'),
      );
      await writeFile(
        join(cwd, 'next.config.mjs'),
        "import base from './next.local-base.mjs';\nexport default { ...base, output: undefined };\n",
      );
      await run(process.execPath, [next, 'build', '--webpack'], {
        cwd,
        env: publicEnv(),
        label: 'local AI web build',
      });
    }
    web = nodeService(
      [next, 'start', '--hostname', '127.0.0.1', '--port', String(ctx.webPort)],
      publicEnv(),
      cwd,
    );
    await web.start(ctx.webUrl + '/acceso');
  }
  async function summary(status, error) {
    const ops = client ? await client.operations() : null,
      receipts = client ? await client.receipts() : [];
    const observed = {
      runId,
      status,
      project: ctx.projectId,
      provider: 'AZURE',
      at: new Date().toISOString(),
      candidate: plan?.candidateFingerprint,
      generationRequestPolicyVersion: plan?.generationRequestPolicyVersion,
      calibrationProtocol: plan?.calibrationProtocol,
      budgetMicroUsd: plan?.budgets.global.maxCostMicroUsd,
      totals: ops?.totals ?? null,
      stages: ops?.stages ?? null,
      receiptsByPhase: Object.fromEntries(
        ['EMBEDDING', 'GENERATION', 'REVIEW'].map((phase) => [
          phase,
          receipts.filter((r) => r.phase === phase).length,
        ]),
      ),
      corpus: prepared?.materials.map((i) => i.fileName),
      error: error ?? null,
    };
    await privateJson(summaryFile, observed);
    return observed;
  }
  try {
    if (action === 'prepare') {
      if (await exists(join(directory, 'authorized-manifest.json')))
        throw new Error('LOCAL_AI_RUN_ALREADY_AUTHORIZED');
      const rates = await verifyRetailRates();
      await privateJson(join(directory, 'retail-prices.json'), rates);
      plan = localAiPlan({
        provider,
        rates,
        fingerprint: null,
        authorization: null,
        latency: onlyProfile ?? values.latency === true,
        calibrationProtocol: protocol,
      });
      if (await exists(planFile)) {
        const old = await readJson(planFile);
        if (
          JSON.stringify(old.azure) !== JSON.stringify(plan.azure) ||
          JSON.stringify(old.budgets) !== JSON.stringify(plan.budgets) ||
          JSON.stringify(old.latency) !== JSON.stringify(plan.latency)
        )
          throw new Error('LOCAL_AI_PREPARATION_CHANGED');
      }
      await privateJson(planFile, plan);
      await startAPI();
      prepared = await prepareEvaluation({
        plan,
        state,
        directory,
        runId,
        reuseCleanFrom,
      });
      return await summary('PREPARED_NO_INFERENCE');
    }
    plan = await readJson(planFile);
    prepared = await readJson(join(directory, 'prepared.json'));
    if (
      prepared.runId !== runId ||
      plan.destination.projectId !== ctx.projectId
    )
      throw new Error('LOCAL_AI_RUN_MISMATCH');
    const rates = await readJson(join(directory, 'retail-prices.json'));
    let latency = plan.budgets.EVALUATION.maxCalls > 0;
    if (plan.latency.concurrentAttempts === 0) latency = 'serial';
    if (plan.latency.serialAttempts === 0) latency = 'concurrent';
    const regenerated = localAiPlan({
      provider,
      rates,
      fingerprint: plan.candidateFingerprint,
      authorization: plan.authorization,
      latency,
      calibrationProtocol: plan.calibrationProtocol,
    });
    if (JSON.stringify(regenerated) !== JSON.stringify(plan))
      throw new Error('LOCAL_AI_DESCRIPTOR_MISMATCH');
    const grantFile = join(directory, 'authorized-manifest.json');
    if (!(await exists(grantFile))) {
      if (
        action !== 'run' ||
        values['max-usd'] !== '5' ||
        !values['approval-ref'] ||
        !values['approved-by'] ||
        !values['expires-at']
      )
        throw new Error('LOCAL_AI_EXPLICIT_AUTHORIZATION_REQUIRED');
      const duration = Date.parse(values['expires-at']) - Date.now();
      if (!(duration > 0 && duration <= 7 * 86400000))
        throw new Error('LOCAL_AI_INVALID_APPROVAL_WINDOW');
      plan.authorization = {
        approvedBy: values['approved-by'],
        reference: values['approval-ref'],
        expiresAt: values['expires-at'],
      };
      plan.candidateFingerprint = await candidateFingerprint();
      await privateJson(planFile, plan);
      await authorizeEvaluation({ plan, prepared, state, directory });
    }
    const { manifest } = await assertEvaluationReady(plan, prepared, {
      verifyCandidate: action === 'run' || action === 'serve',
    });
    if (JSON.stringify(manifest) !== JSON.stringify(await readJson(grantFile)))
      throw new Error('LOCAL_AI_AUTHORIZATION_CHANGED');
    const cap = await readJson(join(directory, 'capability.json'));
    client = new EvaluationClient({
      ...plan.destination,
      runId,
      capability: cap.capability,
      sessions: await EvaluationSessions.load(join(directory, 'sessions.json')),
    });
    let credentials = {};
    if (action !== 'close') {
      if (!values.credentials)
        throw new Error('LOCAL_AI_CREDENTIAL_FILE_REQUIRED');
      credentials = await readLocalAzureCredential(values.credentials);
    }
    const calibrated = async (active) => {
      const artifact = await readJson(join(directory, 'calibration.json'));
      if (artifact.origin !== 'AZURE')
        throw new Error('LOCAL_AI_CALIBRATION_NOT_AZURE');
      await startAPI(
        active
          ? {
              ...provider,
              ...credentials,
              HELP_CALIBRATION_JSON: JSON.stringify(artifact),
              HELP_CALIBRATION_CORPUS_SHA256: prepared.corpusHash,
            }
          : {},
      );
    };
    if (action === 'close') {
      await startAPI();
      await client.operations('/stop', {});
      return await summary('CLOSED');
    }
    if (action === 'serve') {
      await calibrated(true);
      await startWeb();
      console.log(
        JSON.stringify({
          status: 'LOCAL_AI_READY',
          provider: 'AZURE',
          runId,
          web: ctx.webUrl,
        }),
      );
      await new Promise((done) => {
        process.once('SIGINT', done);
        process.once('SIGTERM', done);
      });
      // Windows sends Ctrl+C to child processes as well. The ledger has
      // persisted every inference and close can reconcile the final totals.
      return {
        status: 'STOPPED',
        runId,
        project: ctx.projectId,
        provider: 'AZURE',
      };
    }
    await startAPI({ ...provider, ...credentials });
    await runEvaluation({
      plan,
      prepared,
      directory,
      stages: ['INGESTION', 'CALIBRATION'],
    });
    await calibrated(true);
    await startWeb();
    const status = await client.operations();
    const functionalFile = join(directory, 'functional-browser.json');
    if (
      !(await exists(functionalFile)) ||
      (await readJson(functionalFile)).results.at(-1)?.check !==
        'corrected-feedback'
    ) {
      // The database starts stages idempotently and fences uncertain receipts.
      if (
        status.state === 'STOPPED' ||
        Number(status.totals?.unknownCalls) !== 0
      )
        throw new Error('LOCAL_AI_LEDGER_UNCERTAIN');
      await checkDeliveryInChrome({
        directory,
        client,
        prepared,
        restartApi: calibrated,
      });
    }
    if (plan.budgets.EVALUATION.maxCalls > 0) {
      // The interactive functional path has already admitted requests for the
      // first student's account. The measurement journal begins after that
      // actor's rolling minute expires; it paces every subsequent lane itself.
      const functionalCompletedAt = (await stat(functionalFile)).mtimeMs;
      const remaining = functionalCompletedAt + 60_100 - Date.now();
      if (remaining > 0) await delay(remaining);
      browser = await createEvaluationBrowserDriver({
        plan,
        prepared,
        directory,
        state,
        webOrigin: ctx.webUrl,
      });
      const result = await runEvaluation({
        plan,
        prepared,
        directory,
        stages: ['EVALUATION'],
        browserDriver: browser,
      });
      const selected = ['serial', 'concurrent'].filter(
        (profile) => plan.latency[`${profile}Attempts`] === 25,
      );
      const passed = selected.every((name) =>
        result.profiles.some(
          (item) => item.name === name && item.belowDocumentaryTarget === true,
        ),
      );
      if (!passed)
        return await summary('FUNCTIONAL_VERIFIED_LATENCY_REVIEW_REPORT');
      return await summary(
        selected.length === 2
          ? 'VERIFIED_WITH_LATENCY'
          : 'LATENCY_PROFILE_VERIFIED',
      );
    }
    return await summary('FUNCTIONAL_VERIFIED');
  } catch (error) {
    const code =
      typeof error.message === 'string' && /^[A-Z0-9_:-]+$/.test(error.message)
        ? error.message
        : (error.code ?? error.name);
    if (client && api?.running) await summary('FAILED', code).catch(() => {});
    throw error;
  } finally {
    try {
      await browser?.close();
      await web?.stop();
      await api?.stop();
    } finally {
      await lock.close();
    }
  }
}
if (
  process.argv[1] &&
  import.meta.url === pathToFileURL(resolve(process.argv[1])).href
) {
  try {
    console.log(JSON.stringify(await localAiMain(process.argv.slice(2))));
  } catch (error) {
    const safe =
      typeof error.message === 'string' && /^[A-Z0-9_:-]+$/.test(error.message)
        ? error.message
        : (error.code ?? error.name);
    console.error(JSON.stringify({ status: 'FAILED', reason: safe }));
    process.exitCode = 1;
  }
}
