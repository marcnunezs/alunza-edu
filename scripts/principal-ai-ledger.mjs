import { readFile, realpath } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import { parseArgs } from 'node:util';
import pg from 'pg';
import {
  HELP_QUERY_VERSION,
  TOKENIZER_VERSION,
  verifiedHelpEvidencePolicyFromArtifact,
} from '@alunza/ai';
import { materials } from '../fixtures/demo/materials.mjs';
import { sha256 } from './evaluation-client.mjs';
import { context, readState, root } from './local.mjs';
import {
  evaluationWorkspaceDirectory,
  localAiWorkspaceDirectory,
  localReproductionTarget,
  localReproductionWorkspaceDirectory,
} from './local-target.mjs';

const digest = /^[a-f0-9]{64}$/;
const maintenance = new URL('./principal-ai-ledger.sql', import.meta.url);

async function maintenanceClient(workspace, directory, kind) {
  const ctx = context(
    join(await realpath(resolve(workspace)), directory),
    kind,
  );
  if (resolve(await realpath(ctx.statePath)) !== resolve(ctx.statePath))
    throw new Error('PRINCIPAL_AI_LEDGER_PATH_INVALID');
  const state = await readState(ctx);
  return new pg.Client({
    connectionString: state.migrationUrl,
    connectionTimeoutMillis: 4000,
    statement_timeout: 10000,
  });
}

export async function principalAiDestinationFingerprint() {
  const db = await maintenanceClient(
    root,
    localReproductionWorkspaceDirectory,
    'local-reproduction',
  );
  await db.connect();
  try {
    const {
      rows: [cluster],
    } = await db.query(
      'select system_identifier::text as identity from pg_control_system()',
    );
    return sha256(localReproductionTarget.projectId + ':' + cluster.identity);
  } finally {
    await db.end();
  }
}

// The earlier Azure evaluation used this separate ledger on the same resource.
// Expired grants cannot dispatch. An unexpired grant counts at full reserve.
async function priorLabCommitment(workspace) {
  const db = await maintenanceClient(
    workspace,
    evaluationWorkspaceDirectory,
    'evaluation',
  );
  await db.connect();
  try {
    const {
      rows: [prior],
    } = await db.query(`
      select coalesce(sum(case when r.state in ('AUTHORIZED','RUNNING')
        and r.expires_at > clock_timestamp()
        then greatest((r.manifest->'globalBudget'->>'maxCostMicroUsd')::numeric, s.cost)
        else s.cost end),0)::integer as amount
      from app_private.evaluation_runs r cross join lateral (
        select coalesce(sum(case when state='COMPLETED'
          then coalesce(observed_cost,reserved_cost)
          else greatest(coalesce(observed_cost,0),reserved_cost) end),0) as cost
        from app_private.ai_call_receipts c where c.run_id=r.id
      ) s where r.provider='AZURE'`);
    return prior.amount;
  } finally {
    await db.end();
  }
}

async function calibratedCorpus(db, runId, embeddingFingerprint) {
  const {
    rows: [run],
  } = await db.query(
    `select calibration_artifact as artifact, calibration_artifact_hash as hash,
       manifest->>'corpusHash' as corpus, manifest->'profiles'->'EMBEDDING' as profile
     from app_private.evaluation_runs where id=$1 and provider='AZURE'
       and environment='LAB-EVAL' and state='COMPLETED'
       and manifest->'profiles'->'EMBEDDING'->>'fingerprint'=$2`,
    [runId, embeddingFingerprint],
  );
  if (
    !run?.artifact ||
    run.artifact.runId !== runId ||
    !digest.test(run.corpus)
  )
    throw new Error('PRINCIPAL_AI_CALIBRATION_UNAVAILABLE');
  verifiedHelpEvidencePolicyFromArtifact(
    run.artifact,
    {
      configurationId: run.profile.id,
      embeddingModel: run.profile.model,
      dimensions: run.profile.dimensions,
      queryVersion: HELP_QUERY_VERSION,
      tokenizerVersion: TOKENIZER_VERSION,
      corpusHash: run.corpus,
    },
    run.hash,
  );
  const { rows: docs } = await db.query(
    `select id as "bindingId", content_hash as sha256, class_id as "classId"
     from app_private.evaluation_bindings
     where run_id=$1 and kind='MATERIAL' and stage='INGESTION' order by id`,
    [runId],
  );
  const fixtureHashes = new Set(
    await Promise.all(
      materials.map(
        async (doc) => doc.classId + ':' + sha256(await readFile(doc.filePath)),
      ),
    ),
  );
  const manifestHash = sha256(
    JSON.stringify(
      docs.map(({ bindingId, sha256 }) => ({ bindingId, sha256 })),
    ),
  );
  if (
    manifestHash !== run.corpus ||
    docs.length !== fixtureHashes.size ||
    !docs.every((doc) => fixtureHashes.delete(doc.classId + ':' + doc.sha256))
  )
    throw new Error('PRINCIPAL_AI_CALIBRATION_CORPUS_MISMATCH');
  return {
    artifact: run.artifact,
    artifactHash: run.hash,
    corpusHash: run.corpus,
    sourceHashes: docs.map((doc) => doc.sha256).sort(),
  };
}

// Maintenance is confined to the historically metered local-ai database. The
// application's service gets the bounded allocation and the verified artifact.
export async function allocatePrincipalAiBudget({
  ledgerWorkspace,
  destinationId,
  destinationFingerprint,
  runId,
  embeddingFingerprint,
}) {
  if (
    destinationId !== localReproductionTarget.projectId ||
    !/^alunza-edu-laboratorio-pkg-[a-f0-9]{12}$/.test(destinationId) ||
    !digest.test(destinationFingerprint) ||
    !digest.test(embeddingFingerprint)
  )
    throw new Error('PRINCIPAL_AI_ALLOCATION_DESTINATION_INVALID');
  if (destinationFingerprint !== (await principalAiDestinationFingerprint()))
    throw new Error('PRINCIPAL_AI_ALLOCATION_DESTINATION_INVALID');
  const db = await maintenanceClient(
    ledgerWorkspace,
    localAiWorkspaceDirectory,
    'local-ai',
  );
  await db.connect();
  try {
    await db.query('BEGIN');
    await db.query(
      "select pg_advisory_xact_lock(hashtext('local-ai-delivery-budget'))",
    );
    const evidence = await calibratedCorpus(db, runId, embeddingFingerprint);
    await db.query(await readFile(maintenance, 'utf8'));
    let {
      rows: [allocation],
    } = await db.query(
      'select * from app_private.principal_ai_allocation where singleton',
    );
    if (allocation) {
      if (
        allocation.destination_id !== destinationId ||
        allocation.destination_fingerprint !== destinationFingerprint ||
        allocation.source_run !== runId ||
        allocation.artifact_hash !== evidence.artifactHash
      )
        throw new Error('PRINCIPAL_AI_ALLOCATION_CONFLICT');
    } else {
      const priorLabCost = await priorLabCommitment(ledgerWorkspace);
      const {
        rows: [budget],
      } = await db.query(
        'select least(1000000, 5000000 - $1::integer - app_private.principal_ai_committed(null))::integer as cap',
        [priorLabCost],
      );
      if (budget.cap <= 0) throw new Error('LOCAL_AI_TOTAL_BUDGET_EXCEEDED');
      ({
        rows: [allocation],
      } = await db.query(
        `insert into app_private.principal_ai_allocation
           (destination_id,destination_fingerprint,source_run,artifact_hash,cap_micro_usd,prior_lab_cost_micro_usd)
         values ($1,$2,$3,$4,$5,$6) returning *`,
        [
          destinationId,
          destinationFingerprint,
          runId,
          evidence.artifactHash,
          budget.cap,
          priorLabCost,
        ],
      ));
    }
    await db.query('COMMIT');
    return {
      allocationId: allocation.id,
      destinationId,
      destinationFingerprint,
      capMicroUsd: allocation.cap_micro_usd,
      ...evidence,
    };
  } finally {
    // Closing the connection rolls back a partial verification or reservation.
    await db.end();
  }
}

if (import.meta.main) {
  try {
    const { values } = parseArgs({
      options: {
        'ledger-workspace': { type: 'string' },
        destination: { type: 'string' },
        'destination-fingerprint': { type: 'string' },
        run: { type: 'string' },
        'embedding-fingerprint': { type: 'string' },
      },
    });
    const result = await allocatePrincipalAiBudget({
      ledgerWorkspace: values['ledger-workspace'],
      destinationId: values.destination,
      destinationFingerprint: values['destination-fingerprint'],
      runId: values.run,
      embeddingFingerprint: values['embedding-fingerprint'],
    });
    console.log(JSON.stringify(result));
  } catch (error) {
    console.error(
      /^(PRINCIPAL_AI_|LOCAL_AI_)[A-Z_]+$/.test(error.message)
        ? error.message
        : 'PRINCIPAL_AI_LEDGER_UNAVAILABLE',
    );
    process.exitCode = 1;
  }
}
