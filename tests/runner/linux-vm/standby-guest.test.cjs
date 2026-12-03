const assert = require('node:assert/strict');
const { createHash, randomUUID } = require('node:crypto');
const {
  bindAdmission,
  readAdmission,
  verifyBoot,
} = require('../../../infra/runner/linux-vm/standby/guest.cjs');
const {
  validateRequest,
} = require('../../../infra/runner/linux-vm/protocol.cjs');

const guestSha = '1'.repeat(64);
const pins = {
  capsuleImageId: 'sha256:' + '2'.repeat(64),
  sourceDigest: '3'.repeat(64),
  bundleManifestSha256: '4'.repeat(64),
  bundleSha256: '5'.repeat(64),
  runtime: {
    runtime: 'crun',
    runtimeName: 'alunza-crun',
    runtimeVersion: '1.31',
    runtimePath: '/usr/local/bin/crun',
    runtimeSha256: '6'.repeat(64),
    strategy: 'cold',
  },
};
const boot = {
  ...pins,
  schemaVersion: 1,
  bootId: randomUUID(),
  context: {
    provider: 'local-vm',
    image: pins.capsuleImageId,
    runnerVersion: 'imp-03-quickjs.13',
    hostId: randomUUID(),
    brokerGeneration: randomUUID(),
    brokerVersion: 'local-vm-broker-v1',
    kitManifestSha256: '7'.repeat(64),
    guestSha256: guestSha,
  },
};
const executionId = randomUUID();
const inputJson = JSON.stringify({
  executionId,
  code: 'module.exports.solve=(a,b)=>a+b',
});
const admission = {
  ...boot,
  creationId: randomUUID(),
  executionId,
  maxAdmissions: 1,
  ttlMs: 60000,
  createdAtEpochMs: 1000,
  normalDeadlineEpochMs: 31000,
  cleanupDeadlineEpochMs: 41000,
  inputJson,
  inputSha256: createHash('sha256').update(inputJson).digest('hex'),
};

function frame(bytes) {
  const prefix = Buffer.alloc(4);
  prefix.writeUInt32BE(bytes.length);
  return Buffer.concat([prefix, bytes]);
}
function source(bytes, chunk = bytes.length) {
  let pos = 0;
  return {
    read: (target, offset, length) => {
      const n = bytes.copy(
        target,
        offset,
        pos,
        Math.min(bytes.length, pos + length, pos + chunk),
      );
      pos += n;
      return n;
    },
    get consumed() {
      return pos;
    },
  };
}

test('bootstrap accepts only the pinned engine, DMI boot and guest identity before admission', () => {
  assert.equal(verifyBoot(boot, pins, boot.bootId, guestSha), boot);
  for (const changed of [
    { ...boot, bootId: randomUUID() },
    { ...boot, sourceDigest: 'f'.repeat(64) },
    { ...boot, inputJson },
    { ...boot, executionId },
    { ...boot, context: { ...boot.context, tests: [] } },
    { ...boot, context: { ...boot.context, guestSha256: 'f'.repeat(64) } },
    { ...boot, runtime: { ...pins.runtime, strategy: 'other' } },
  ])
    assert.throws(() => verifyBoot(changed, pins, boot.bootId, guestSha));
});

test('one fragmented frame binds the unchanged execution contract to exactly that virgin boot', async () => {
  const encoded = frame(Buffer.from(JSON.stringify(admission)));
  const peer = source(Buffer.concat([encoded, encoded]), 5);
  const read = await readAdmission(peer.read, () => 500);
  assert.deepEqual(bindAdmission(boot, read, validateRequest), admission);
  assert.equal(peer.consumed, encoded.length);
  for (const changed of [
    { ...read, bootId: randomUUID() },
    { ...read, inputSha256: 'e'.repeat(64) },
    { ...read, ttlMs: 61000 },
    { ...read, maxAdmissions: 2 },
    { ...read, context: { ...boot.context, brokerGeneration: randomUUID() } },
    {
      ...read,
      context: { ...boot.context, kitManifestSha256: 'f'.repeat(64) },
    },
  ])
    assert.throws(() => bindAdmission(boot, changed, validateRequest));
});

test('a disconnected virgin can receive one later connection; an interrupted assignment is final', async () => {
  const peer = source(frame(Buffer.from('{"test":1}')), 2);
  let reads = 0;
  const waitingRead = (...args) => {
    if (reads++ === 0) return 0;
    if (reads === 2)
      throw Object.assign(new Error('not ready'), { code: 'EAGAIN' });
    return peer.read(...args);
  };
  assert.deepEqual(
    await readAdmission(
      waitingRead,
      () => 100,
      async () => {},
    ),
    { test: 1 },
  );
  for (const incomplete of [
    Buffer.from([0]),
    frame(Buffer.from('{"test":1}')).subarray(0, 9),
  ]) {
    await assert.rejects(
      readAdmission(source(incomplete).read, () => 500),
      /interrupted/,
    );
  }
});

test('declared frame length, exact UTF-8 encoding and absolute idle deadline are enforced', async () => {
  const tooLarge = Buffer.alloc(4);
  tooLarge.writeUInt32BE(2097153);
  for (const bytes of [
    tooLarge,
    Buffer.alloc(4),
    frame(Buffer.from([34, 0xff, 34])),
    frame(Buffer.from('{')),
  ])
    await assert.rejects(readAdmission(source(bytes).read, () => 500));
  let budget = 2;
  await assert.rejects(
    readAdmission(
      () => 0,
      () => {
        if (--budget <= 0) throw new Error('deadline');
        return budget;
      },
      async () => {},
    ),
    /deadline/,
  );
});
