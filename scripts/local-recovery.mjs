import { randomBytes } from 'node:crypto';
import {
  mkdir,
  readdir,
  readFile,
  realpath,
  writeFile,
} from 'node:fs/promises';
import { performance } from 'node:perf_hooks';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { isDeepStrictEqual } from 'node:util';
import { root } from './local.mjs';
import { readCoverageCandidate } from './quality-coverage.mjs';
import {
  createDemoBackup,
  demoFingerprint,
  readRecoveryCatalog,
  recoveryBackupDirectory,
  removeRecoveryVolumes,
  restoreDemoBackup,
  verifyRecoveryBackup,
} from './local-recovery-backup.mjs';
import { withRecoveryRuntime } from './local-recovery-runtime.mjs';

const newId = () => randomBytes(6).toString('hex');

export function parseRecoveryArgs(args) {
  if (args.length === 1 && args[0] === 'backup') return { mode: 'backup' };
  const flags = args.slice(2);
  if (
    args[0] === 'verify' &&
    /^[a-f0-9]{12}$/.test(args[1]) &&
    new Set(flags).size === flags.length &&
    flags.every((flag) =>
      ['--compare-demo', '--exact-candidate', '--check-revocation'].includes(
        flag,
      ),
    )
  )
    return {
      mode: 'verify',
      backupId: args[1],
      compareDemo: flags.includes('--compare-demo'),
      exactCandidate: flags.includes('--exact-candidate'),
      checkRevocation: flags.includes('--check-revocation'),
    };
  throw new Error('RECOVERY_ARGUMENTS_INVALID');
}

async function reportDirectory() {
  const directory = join(root, '.local/evidence/local-recovery');
  await mkdir(directory, { recursive: true, mode: 0o700 });
  if (resolve(await realpath(directory)) !== directory)
    throw new Error('RECOVERY_REPORT_PATH_INVALID');
  return directory;
}

// Diagnostics from Docker, PostgreSQL and browser processes may contain credentials.
function failureCode(error) {
  const code = /^(?:LOCAL_DEMO_|LOCAL_RECOVERY_|RECOVERY_)[A-Z0-9_]+/.exec(
    error?.message,
  );
  return code?.[0] ?? 'RECOVERY_STEP_FAILED';
}

function requireMatch(actual, expected, code) {
  if (!isDeepStrictEqual(actual, expected)) throw new Error(code);
}

export async function verifyRestoration({
  backupId,
  compareDemo = false,
  exactCandidate = false,
  checkRevocation = false,
}) {
  const started = performance.now();
  const backupDir = recoveryBackupDirectory(backupId);
  const receiptDir = await reportDirectory();
  const runId = newId();
  const path = join(receiptDir, `restore-${runId}.json`);
  const report = {
    version: 1,
    runId,
    backupId,
    status: 'running',
    exactCandidate,
    checkRevocation,
    startedAt: new Date().toISOString(),
    checks: {},
    failures: [],
  };
  let volumes, sourceBefore, stage;
  const step = (name) => {
    stage = name;
    console.log(`[restauración ${runId}] ${stage}`);
  };
  const fail = (where, error) =>
    report.failures.push({ stage: where, code: failureCode(error) });
  await writeFile(path, JSON.stringify(report) + '\n', {
    flag: 'wx',
    mode: 0o600,
  });
  try {
    step('integridad del respaldo');
    const manifest = await verifyRecoveryBackup(backupId);
    report.backupCommit = manifest.commit;
    report.backupSourceDigest = manifest.sourceDigest;
    report.candidate = await readCoverageCandidate();
    report.checks.sameSourcesAsBackup =
      report.candidate.sourceDigest === manifest.sourceDigest;
    report.checks.sameCommitAsBackup =
      report.candidate.commit === manifest.commit;
    report.checks.backupVerified = true;
    if (
      exactCandidate &&
      !(report.checks.sameSourcesAsBackup && report.checks.sameCommitAsBackup)
    )
      throw new Error('RECOVERY_EXACT_CANDIDATE_MISMATCH');
    report.recoveryPoint = {
      timeline: manifest.wal.timeline ?? 1,
      startLsn: manifest.wal.startLsn,
      endLsn: manifest.wal.endLsn,
      segments: manifest.wal.segments,
    };
    if (compareDemo) {
      step('lectura de la demo original');
      sourceBefore = await demoFingerprint();
    }
    step('restauración en volúmenes vacíos');
    volumes = await restoreDemoBackup(backupId, runId);
    report.projectId = volumes.projectId;
    report.checks.volumesRestored = true;
    step('arranque local de los servicios restaurados');
    await withRecoveryRuntime(
      {
        projectId: volumes.projectId,
        backupDir,
        owner: volumes.owner,
        checkData: async () => {
          step('comparación de PostgreSQL y Storage');
          const restored = await demoFingerprint(volumes.projectId);
          const expectedTables = new Map(
            manifest.fingerprint.tables.map((row) => [row[0], row]),
          );
          const actualTables = new Map(
            restored.tables.map((row) => [row[0], row]),
          );
          report.checks.changedTables = [
            ...new Set([...expectedTables.keys(), ...actualTables.keys()]),
          ].filter(
            (name) =>
              !isDeepStrictEqual(
                expectedTables.get(name),
                actualTables.get(name),
              ),
          );
          report.checks.storageMatches =
            restored.storageSha256 === manifest.fingerprint.storageSha256;
          requireMatch(
            restored,
            manifest.fingerprint,
            'RECOVERY_RESTORED_DATA_MISMATCH',
          );
          report.checks.tables = restored.tables.length;
          report.checks.storageSha256 = restored.storageSha256;
          if (manifest.catalog || exactCandidate) {
            const catalog = await readRecoveryCatalog(volumes.projectId);
            if (manifest.catalog) {
              requireMatch(
                catalog,
                manifest.catalog,
                'RECOVERY_RESTORED_CATALOG_MISMATCH',
              );
              report.checks.catalogMatchesBackup = true;
            }
            if (exactCandidate) {
              const files = await readdir(join(root, 'supabase/migrations'));
              const versions = files
                .filter((name) => name.endsWith('.sql'))
                .map((name) => {
                  const version = /^(\d{14})_.+\.sql$/.exec(name)?.[1];
                  if (!version)
                    throw new Error('RECOVERY_CANDIDATE_MIGRATION_FILENAME');
                  return version;
                })
                .sort();
              requireMatch(
                catalog.migrations,
                versions,
                'RECOVERY_CANDIDATE_MIGRATIONS_MISMATCH',
              );
              report.checks.migrationsMatchCandidate = true;
            }
            report.catalog = catalog;
          }
          report.dataVerifiedAt = new Date().toISOString();
          step('compilación y arranque de web y API');
        },
      },
      async ({ state }) => {
        const snapshot = JSON.parse(
          await readFile(join(backupDir, 'three-role-snapshot.json'), 'utf8'),
        );
        step('verificación por API de los tres roles y permisos');
        const { runRestoredDemoCheck } = await import('./local-demo-check.mjs');
        report.http = await runRestoredDemoCheck({ state, snapshot });
        if (report.http.status !== 'passed')
          throw new Error('RECOVERY_RESTORED_HTTP_FAILED');
        step('verificación en Chrome de los tres roles');
        const { runRestoredBrowserCheck } =
          await import('./local-recovery-roles-browser.mjs');
        report.browser = await runRestoredBrowserCheck({ state, snapshot });
        if (report.browser.status !== 'passed')
          throw new Error('RECOVERY_RESTORED_BROWSER_FAILED');
        if (checkRevocation) {
          step('revocación con JWT anterior en la copia');
          const { verifyRestoredRevocation } =
            await import('./local-recovery-revocation.mjs');
          report.retainedToken = await verifyRestoredRevocation(
            state,
            volumes.owner,
          );
        }
        report.applicationVerifiedAt = new Date().toISOString();
        step('cierre del entorno de ensayo');
      },
    );
    report.checks.servicesClosed = true;
  } catch (error) {
    fail(stage, error);
  } finally {
    if (volumes) {
      try {
        await removeRecoveryVolumes(volumes.projectId, volumes.owner);
        report.checks.volumesRemoved = true;
      } catch (error) {
        fail('retirada de volúmenes temporales', error);
      }
    }
    if (sourceBefore) {
      try {
        requireMatch(
          await demoFingerprint(),
          sourceBefore,
          'RECOVERY_ORIGINAL_CHANGED',
        );
        report.checks.originalPreserved = true;
      } catch (error) {
        fail('comparación final de la demo original', error);
      }
    }
    if (report.candidate) {
      try {
        requireMatch(
          await readCoverageCandidate(),
          report.candidate,
          'RECOVERY_CANDIDATE_CHANGED',
        );
        report.checks.candidateUnchanged = true;
      } catch (error) {
        fail('identidad de las fuentes', error);
      }
    }
    report.finishedAt = new Date().toISOString();
    report.elapsedMs = Math.round(performance.now() - started);
    report.status = report.failures.length ? 'failed' : 'passed';
    await writeFile(path, JSON.stringify(report, null, 2) + '\n');
  }
  return {
    status: report.status,
    runId,
    backupId,
    report: path,
    failures: report.failures,
  };
}

if (
  process.argv[1] &&
  import.meta.url === pathToFileURL(resolve(process.argv[1])).href
) {
  try {
    const args = parseRecoveryArgs(process.argv.slice(2));
    if (args.mode === 'backup') {
      const backupId = newId();
      console.log(
        `[respaldo ${backupId}] PostgreSQL, Storage y configuración privada de DEMO`,
      );
      const manifest = await createDemoBackup(backupId);
      await verifyRecoveryBackup(backupId);
      console.log(
        JSON.stringify(
          {
            status: 'backed-up',
            backupId,
            commit: manifest.commit,
            directory: recoveryBackupDirectory(backupId),
          },
          null,
          2,
        ),
      );
    } else {
      const result = await verifyRestoration(args);
      console.log(JSON.stringify(result, null, 2));
      if (result.status !== 'passed') process.exitCode = 1;
    }
  } catch (error) {
    console.error(
      JSON.stringify({ status: 'failed', code: failureCode(error) }),
    );
    process.exitCode = 1;
  }
}
