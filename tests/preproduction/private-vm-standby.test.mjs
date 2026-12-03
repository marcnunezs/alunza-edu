import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { mkdtemp, readFile, readdir, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import { test } from '@jest/globals';
import {
  validateReadyWave,
  waitForStandbyWave,
} from '../integration/private-vm-standby.mjs';

const campaignId = randomUUID();
const generation = randomUUID();
const request = { campaignId, wave: 1 };
const signal = {
  ...request,
  generation,
  readyAt: new Date().toISOString(),
  bootIds: Array.from({ length: 4 }, () => randomUUID()),
};

test('accepts only four distinct clean boots from this wave and generation', () => {
  validateReadyWave(signal, request, new Set(), generation);
  for (const invalid of [
    { campaignId: randomUUID() },
    { wave: 2 },
    { generation: randomUUID() },
    { readyAt: 'missing' },
    { bootIds: signal.bootIds.slice(0, 3) },
    { bootIds: Array(4).fill(signal.bootIds[0]) },
    { readyEpochMsByBoot: {} },
    {
      readyEpochMsByBoot: Object.fromEntries(
        signal.bootIds.map((id) => [id, Date.parse(signal.readyAt) + 1]),
      ),
    },
  ])
    assert.throws(() =>
      validateReadyWave(
        { ...signal, ...invalid },
        request,
        new Set(),
        generation,
      ),
    );
  assert.throws(
    () =>
      validateReadyWave(
        signal,
        request,
        new Set([signal.bootIds[1]]),
        generation,
      ),
    /STANDBY_BOOT_REUSED/,
  );
  validateReadyWave(
    {
      ...signal,
      readyEpochMsByBoot: Object.fromEntries(
        signal.bootIds.map((id) => [id, Date.parse(signal.readyAt) - 1]),
      ),
    },
    request,
    new Set(),
    generation,
  );
});

test('waits for the operator before release and preserves an earlier request', async () => {
  const directory = await mkdtemp(join(tmpdir(), 'alunza-standby-wave-'));
  try {
    const previousBoots = new Set();
    const options = {
      ...request,
      directory,
      authenticated: 8,
      previousBoots,
      deadline: Date.now() + 3000,
    };
    const gate = waitForStandbyWave(options);
    const requestFile = 'awaiting-wave-1.json';
    while (
      !(await readdir(directory)).includes(requestFile) &&
      Date.now() < options.deadline
    )
      await delay(2);
    const readyRequest = JSON.parse(
      await readFile(join(directory, requestFile)),
    );
    assert.deepEqual(Object.keys(readyRequest).sort(), [
      'authenticated',
      'awaitingSince',
      'campaignId',
      'wave',
    ]);
    assert.equal(readyRequest.campaignId, campaignId);
    assert.equal(previousBoots.size, 0);
    await writeFile(
      join(directory, 'ready-wave-1.json'),
      JSON.stringify(signal),
      { flag: 'wx' },
    );
    const { evidence } = await gate;
    assert.deepEqual([...previousBoots], signal.bootIds);
    assert.equal(evidence.authenticated, 8);
    assert.ok(evidence.awaitingToReadyObservedMs >= 0);
    await assert.rejects(waitForStandbyWave(options), { code: 'EEXIST' });
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
});
