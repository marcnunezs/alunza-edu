import assert from 'node:assert/strict';
import { createHash, randomUUID } from 'node:crypto';
import { link, readFile, unlink, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { performance } from 'node:perf_hooks';
import { setTimeout as delay } from 'node:timers/promises';

const uuid = /^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/;

export async function observeDatabaseClock(pool) {
  const settings = (
    await pool.query(`SELECT current_user AS role,
    current_setting('fsync') AS fsync, current_setting('synchronous_commit') AS synchronous_commit,
    current_setting('wal_sync_method') AS wal_sync_method,
    current_setting('track_commit_timestamp') AS track_commit_timestamp`)
  ).rows[0];
  assert.equal(settings.role, 'alunza_app');
  assert.equal(settings.fsync, 'on');
  assert.equal(settings.synchronous_commit, 'on');
  const samples = [];
  for (let i = 0; i < 9; i++) {
    const start = performance.now();
    const clientStartMs = Date.now();
    const { rows } = await pool.query(
      'SELECT extract(epoch FROM clock_timestamp())*1000 AS epoch_ms',
    );
    const clientEndMs = Date.now();
    const dbEpochMs = Number(rows[0].epoch_ms);
    samples.push({
      clientStartMs,
      clientEndMs,
      dbEpochMs,
      monotonicRttMs: performance.now() - start,
      // The integer client epoch timestamps truncate up to one millisecond.
      dbMinusClientMinMs: dbEpochMs - clientEndMs - 1,
      dbMinusClientMaxMs: dbEpochMs - clientStartMs,
    });
  }
  return {
    observedAt: new Date().toISOString(),
    settings,
    wallClockPrecisionMs: 1,
    fastest: samples.reduce((a, b) =>
      a.monotonicRttMs < b.monotonicRttMs ? a : b,
    ),
    samples,
  };
}

export function validateReadyWave(signal, request, previousBoots, generation) {
  assert.equal(
    signal.campaignId,
    request.campaignId,
    'FOREIGN_STANDBY_CAMPAIGN',
  );
  assert.equal(signal.wave, request.wave, 'WRONG_STANDBY_WAVE');
  assert.match(signal.generation, uuid);
  if (generation)
    assert.equal(signal.generation, generation, 'STANDBY_GENERATION_CHANGED');
  assert.ok(
    typeof signal.readyAt === 'string' &&
      Number.isFinite(Date.parse(signal.readyAt)),
    'MISSING_STANDBY_READY_TIME',
  );
  assert.ok(
    Array.isArray(signal.bootIds) &&
      signal.bootIds.length === 4 &&
      new Set(signal.bootIds).size === 4,
    'FOUR_DISTINCT_STANDBY_BOOTS_REQUIRED',
  );
  for (const bootId of signal.bootIds) {
    assert.match(bootId, uuid);
    assert.ok(!previousBoots.has(bootId), 'STANDBY_BOOT_REUSED');
  }
  if (signal.readyEpochMsByBoot !== undefined) {
    assert.deepEqual(
      Object.keys(signal.readyEpochMsByBoot).sort(),
      [...signal.bootIds].sort(),
      'STANDBY_READY_TIMESTAMPS_INCOMPLETE',
    );
    for (const timestamp of Object.values(signal.readyEpochMsByBoot)) {
      assert.ok(
        Number.isSafeInteger(timestamp) &&
          timestamp > 0 &&
          timestamp <= Date.parse(signal.readyAt),
        'INVALID_BOOT_READY_TIME',
      );
    }
  }
}

// The operator sees the complete request or no file. A new campaign must use a
// new signal directory so a concurrent writer can never replace another wave.
export async function waitForStandbyWave(options) {
  const {
    directory,
    campaignId,
    wave,
    authenticated,
    previousBoots,
    generation,
    deadline,
  } = options;
  const awaitingStart = performance.now();
  const request = {
    campaignId,
    wave,
    authenticated,
    awaitingSince: new Date().toISOString(),
  };
  const pending = join(directory, 'awaiting-wave-' + wave + '.json');
  const staging = pending + '.' + randomUUID();
  await writeFile(staging, JSON.stringify(request) + '\n', {
    flag: 'wx',
    mode: 0o600,
  });
  try {
    await link(staging, pending);
  } finally {
    await unlink(staging);
  }
  const ready = join(directory, 'ready-wave-' + wave + '.json');
  while (Date.now() < deadline) {
    let bytes;
    try {
      bytes = await readFile(ready, 'utf8');
    } catch (error) {
      if (error.code !== 'ENOENT') throw error;
      await delay(50);
      continue;
    }
    const signal = JSON.parse(bytes);
    validateReadyWave(signal, request, previousBoots, generation);
    for (const id of signal.bootIds) previousBoots.add(id);
    return {
      awaitingStart,
      evidence: {
        ...request,
        readyAt: signal.readyAt,
        generation: signal.generation,
        bootIds: signal.bootIds,
        ...(signal.readyEpochMsByBoot && {
          readyEpochMsByBoot: signal.readyEpochMsByBoot,
        }),
        signalSha256: createHash('sha256').update(bytes).digest('hex'),
        readyObservedAt: new Date().toISOString(),
        awaitingToReadyObservedMs: performance.now() - awaitingStart,
        awaitingToHostReadyWallMs:
          Date.parse(signal.readyAt) - Date.parse(request.awaitingSince),
      },
    };
  }
  throw new Error('STANDBY_REPLENISHMENT_DEADLINE');
}
