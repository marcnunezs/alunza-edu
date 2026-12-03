// Read-only, after the HTTP benchmark and before the private database stops.
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { run } from '../../scripts/local.mjs';
import { ctx, profileDirectory } from './private-vm-profile.mjs';

const campaignId = process.argv[2];
assert.match(campaignId ?? '', /^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/);
const directory = join(profileDirectory, 'runs', campaignId);
const report = JSON.parse(
  await readFile(join(directory, 'summary.json'), 'utf8'),
);
assert.equal(report.campaignId, campaignId);
assert.equal(report.status, 'passed');
assert.equal(report.profile, 'four-simultaneous');
const raw = await readFile(join(directory, 'http.jsonl'));
assert.equal(
  createHash('sha256').update(raw).digest('hex'),
  report.rawVerified.sha256,
);
const lines = (bytes) =>
  bytes
    .toString('utf8')
    .trim()
    .split('\n')
    .map((line) => JSON.parse(line));
const offers = lines(raw).filter(
  (r) => /^wave-[1-5]$/.test(r.phase) && r.status === 201,
);
const durable = lines(await readFile(join(directory, 'durable.jsonl')));
const xids = new Map();
for (const offer of offers) {
  const receipt = durable.find(
    (r) =>
      r.phase === offer.phase &&
      r.key === offer.key &&
      r.facts.attemptId === offer.attemptId,
  );
  const xid = receipt?.studentEvidence.attemptTransactionId;
  assert.match(xid, /^\d+$/);
  assert.ok(!xids.has(xid), 'DUPLICATE_ATTEMPT_XID');
  xids.set(xid, offer);
}
assert.equal(offers.length, report.target.admitted);
for (const position of [report.wal.start, report.wal.end])
  assert.match(position, /^[A-F0-9]+\/[A-F0-9]+$/);
const container = 'supabase_db_' + ctx.projectId;
const label = await run('docker', [
  'inspect',
  '--format',
  '{{ index .Config.Labels "com.supabase.cli.project" }}',
  container,
]);
assert.equal(label.stdout.trim(), ctx.projectId);
const { stdout, code } = await run(
  'docker',
  [
    'exec',
    '-u',
    'postgres',
    container,
    'sh',
    '-c',
    'exec pg_waldump -p "$PGDATA/pg_wal" -r Transaction -s "$1" -e "$2"',
    'alunza-commit-times',
    report.wal.start,
    report.wal.end,
  ],
  { allowFailure: true },
);
assert.equal(code, 0, 'WAL_RANGE_UNAVAILABLE');
const results = [];
for (const line of stdout.split('\n')) {
  const match =
    /\btx:\s*(\d+),\s*lsn:\s*([A-F0-9/]+),.*\bdesc: COMMIT (\d{4}-\d\d-\d\d \d\d:\d\d:\d\d(?:\.\d+)? UTC)\b/.exec(
      line,
    );
  const offer = match && xids.get(match[1]);
  if (!offer) continue;
  const committedAt = match[3].replace(' ', 'T').replace(' UTC', 'Z');
  results.push({
    wave: Number(offer.phase.slice(5)),
    index: offer.index,
    attemptId: offer.attemptId,
    executionId: offer.executionId,
    transactionId: match[1],
    walCommitLsn: match[2],
    committedAt,
    finishedAt: offer.finishedAt,
    // Wall-clock timestamps have millisecond precision at the HTTP client; the measured ACK uses its monotonic timer.
    commitFromGroupStartMs:
      Date.parse(committedAt) - Date.parse(offer.startedAt) + offer.offsetMs,
    ackFromGroupStartMs: offer.sinceWaveMs,
  });
}
assert.equal(results.length, xids.size, 'MISSING_WAL_COMMIT');
assert.equal(new Set(results.map((r) => r.transactionId)).size, results.length);
const groups = report.waves.map((wave) => {
  const observed = results.filter((r) => r.wave === wave.wave);
  const lastCommitFromGroupStartMs = observed.length
    ? Math.max(...observed.map((r) => r.commitFromGroupStartMs))
    : null;
  return {
    wave: wave.wave,
    commits: observed.length,
    lastCommitFromGroupStartMs,
    fourthHttpAckMs: wave.allFourSavedMs,
    allFourCommitsBelow5000Ms:
      observed.length === 4 && lastCommitFromGroupStartMs < 5000,
    allFourHttpAcksBelow5000Ms: wave.allFourSavedBelow5000Ms,
  };
});
const proof = {
  schemaVersion: 2,
  campaignId,
  observedAt: new Date().toISOString(),
  source:
    'PostgreSQL transaction manager WAL COMMIT matched to app.attempts.xmin',
  wal: report.wal,
  groups,
  results,
};
await writeFile(
  join(directory, 'wal-commits.json'),
  JSON.stringify(proof, null, 2) + '\n',
  { flag: 'wx', mode: 0o600 },
);
console.log(JSON.stringify({ campaignId, commits: results.length, groups }));
