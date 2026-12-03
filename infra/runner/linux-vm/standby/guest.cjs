'use strict';

const assert = require('node:assert/strict');
const { execFileSync } = require('node:child_process');
const { createHash } = require('node:crypto');
const fs = require('node:fs');
const os = require('node:os');
const { setTimeout: delay } = require('node:timers/promises');
const { pathToFileURL } = require('node:url');

const root = '/opt/alunza-single';
const boundary = '/sys/fs/cgroup/alunzasingleexecutor.slice';
const maxFrame = 2097152;
const portName = 'org.alunza.admission.v1';
const uuid =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;
const digest = (bytes) => createHash('sha256').update(bytes).digest('hex');
const utf8 = (bytes) => new TextDecoder('utf-8', { fatal: true }).decode(bytes);
const keys = (value, expected) =>
  assert.deepEqual(Object.keys(value).sort(), [...expected].sort());

function verifyBoot(boot, pins, dmiId, guestSha256) {
  keys(boot, ['schemaVersion', 'bootId', 'context', ...Object.keys(pins)]);
  assert.equal(boot.schemaVersion, 1);
  assert.match(boot.bootId, uuid);
  assert.equal(boot.bootId, dmiId);
  for (const key of Object.keys(pins)) assert.deepEqual(boot[key], pins[key]);
  const ctx = boot.context;
  keys(ctx, [
    'provider',
    'image',
    'runnerVersion',
    'hostId',
    'kitManifestSha256',
    'brokerVersion',
    'guestSha256',
    'brokerGeneration',
  ]);
  assert.equal(ctx.provider, 'local-vm');
  assert.equal(ctx.image, pins.capsuleImageId);
  assert.equal(ctx.runnerVersion, 'imp-03-quickjs.13');
  assert.equal(ctx.brokerVersion, 'local-vm-broker-v1');
  assert.equal(ctx.guestSha256, guestSha256);
  assert.match(ctx.kitManifestSha256, /^[a-f0-9]{64}$/);
  assert.match(ctx.hostId, uuid);
  assert.match(ctx.brokerGeneration, uuid);
  return boot;
}

function bindAdmission(boot, request, validateRequest) {
  const admission = validateRequest(request);
  for (const key of Object.keys(boot))
    assert.deepEqual(admission[key], boot[key]);
  return admission;
}

// The chardev can return EOF until the host connects to assign this virgin.
// EOF in a partial frame retires the VM. Read exactly one frame per boot.
async function readAdmission(read, remaining, pause = delay) {
  let received = 0;
  async function exact(size) {
    const result = Buffer.alloc(size);
    for (let offset = 0; offset < size;) {
      remaining();
      let n;
      try {
        n = read(result, offset, size - offset);
      } catch (error) {
        if (error.code !== 'EAGAIN' && error.code !== 'EWOULDBLOCK')
          throw error;
      }
      if (n === 0 && received > 0)
        throw new Error('Admission frame interrupted');
      if (!n) {
        await pause(Math.min(10, remaining()));
        continue;
      }
      offset += n;
      received += n;
    }
    return result;
  }
  const size = (await exact(4)).readUInt32BE();
  assert.ok(size > 0 && size <= maxFrame);
  return JSON.parse(utf8(await exact(size)));
}

async function openAdmissionPort(remaining) {
  const sys = '/sys/class/virtio-ports';
  for (;;) {
    remaining();
    if (fs.existsSync(sys)) {
      const matches = fs
        .readdirSync(sys)
        .filter((name) => /^vport\d+p2$/.test(name))
        .filter(
          (name) =>
            fs.readFileSync(`${sys}/${name}/name`, 'utf8').trim() === portName,
        );
      assert.ok(matches.length <= 1);
      if (matches.length) {
        const name = matches[0];
        const fd = fs.openSync(
          '/dev/' + name,
          fs.constants.O_RDONLY |
            fs.constants.O_NOFOLLOW |
            fs.constants.O_NONBLOCK,
        );
        try {
          const stat = fs.fstatSync(fd);
          assert.ok(stat.isCharacterDevice() && stat.uid === 0);
          const link = fs.realpathSync(
            '/sys/dev/char/' +
              fs.readFileSync(`${sys}/${name}/dev`, 'utf8').trim(),
          );
          assert.equal(fs.realpathSync(`${sys}/${name}`), link);
          const [major, minor] = fs
            .readFileSync(`${sys}/${name}/dev`, 'utf8')
            .trim()
            .split(':')
            .map(BigInt);
          const device =
            ((major & 0xfffn) << 8n) |
            ((major & ~0xfffn) << 32n) |
            (minor & 0xffn) |
            ((minor & ~0xffn) << 12n);
          assert.equal(BigInt(stat.rdev), device);
          fs.fchmodSync(fd, 0o600);
          return fd;
        } catch (error) {
          fs.closeSync(fd);
          throw error;
        }
      }
    }
    await delay(Math.min(10, remaining()));
  }
}

function writeReceipt(prefix, body) {
  const bytes = Buffer.from(prefix + JSON.stringify(body) + '\n');
  assert.ok(bytes.length <= 1048576);
  for (let offset = 0; offset < bytes.length;) {
    const n = fs.writeSync(1, bytes, offset);
    assert.ok(n > 0);
    offset += n;
  }
}

function remainingTime(until) {
  const ms = Math.floor(until - performance.now());
  assert.ok(ms > 0);
  return ms;
}

function command(name, args, timeout) {
  return execFileSync(name, args, {
    encoding: 'utf8',
    timeout,
    maxBuffer: 131072,
    env: {
      PATH: '/usr/local/bin:/usr/bin:/bin',
      LANG: 'C',
      DOCKER_HOST: 'unix:///run/alunza-docker.sock',
    },
    stdio: ['ignore', 'pipe', 'pipe'],
  }).trim();
}

async function main() {
  assert.equal(process.platform, 'linux');
  assert.equal(process.getuid(), 0);
  const readText = (path) => fs.readFileSync(path, 'utf8').trim();
  assert.equal(readText('/sys/class/dmi/id/sys_vendor'), 'QEMU');
  assert.deepEqual(fs.readdirSync('/sys/class/net'), ['lo']);
  // Kernel uptime includes time spent starting userspace. The host guardian
  // independently enforces the earlier deadline from creation of this QEMU.
  const ttl =
    performance.now() +
    60000 -
    1000 * Number(readText('/proc/uptime').split(' ')[0]);
  const remaining = () => remainingTime(ttl);
  const pins = JSON.parse(readText(root + '/standby-pins.json'));
  const boot = verifyBoot(
    JSON.parse(
      readText('/sys/firmware/qemu_fw_cfg/by_name/opt/alunza/standby/raw'),
    ),
    pins,
    readText('/sys/class/dmi/id/product_uuid').toLowerCase(),
    digest(fs.readFileSync(__filename)),
  );
  // A restarted unit can never publish READY again, even after an invalid input.
  fs.writeFileSync('/run/alunza-standby-once', boot.bootId, {
    flag: 'wx',
    mode: 0o600,
  });
  const { verifyEnvelope, verifyExtractedBundle } = require('./guest-v3.cjs');
  const { validateRequest } = require('./protocol.cjs');
  const { dockerRead, waitForEngine } = require('./engine-http.cjs');
  const bundle = root + '/runner-dist';
  let admission, port;
  const emit = (value) =>
    writeReceipt('ALUNZA_VM ', {
      bootId: boot.bootId,
      executionId: admission.executionId,
      creationId: admission.creationId,
      ...value,
    });
  try {
    const bytes = fs.readFileSync(root + '/runner-bundle.json');
    assert.equal(digest(bytes), pins.bundleManifestSha256);
    assert.equal(
      digest(fs.readFileSync(root + '/runner.tar.gz')),
      pins.bundleSha256,
    );
    const manifest = JSON.parse(utf8(bytes));
    assert.equal(process.version, manifest.runtime.node);
    assert.equal(manifest.sourceDigest, pins.sourceDigest);
    verifyExtractedBundle(manifest, bundle);
    const observedEnvelope = (info) => {
      const envelope = {
        cpuCount: os.availableParallelism(),
        memoryMax: readText(boundary + '/memory.max'),
        swapMax: readText(boundary + '/memory.swap.max'),
        cpuMax: readText(boundary + '/cpu.max'),
        selfGroup: readText('/proc/self/cgroup'),
        cgroupVersion: info.CgroupVersion,
        cgroupDriver: info.CgroupDriver,
      };
      verifyEnvelope(envelope);
      const pid = readText('/run/alunza-docker.pid');
      assert.match(pid, /^[1-9][0-9]{0,8}$/);
      assert.ok(
        readText('/proc/' + pid + '/cgroup').startsWith(
          '0::/alunzasingleexecutor.slice/',
        ),
      );
      return envelope;
    };
    const first = await waitForEngine(remaining);
    observedEnvelope(first);
    assert.deepEqual(
      await dockerRead('/containers/json?all=1', remaining()),
      [],
    );
    delete process.env.DOCKER_CONTEXT;
    delete process.env.DOCKER_API_VERSION;
    process.env.DOCKER_HOST = 'unix:///run/alunza-docker.sock';
    const runner = await import(
      pathToFileURL(bundle + '/packages/runner/dist/index.js').href
    );
    const { IMAGE_TAG } = await import(
      pathToFileURL(bundle + '/infra/runner/capsule.mjs').href
    );
    assert.equal(
      command(
        'docker',
        ['image', 'inspect', pins.capsuleImageId, '--format', '{{.Id}}'],
        remaining(),
      ),
      pins.capsuleImageId,
    );
    command('docker', ['tag', pins.capsuleImageId, IMAGE_TAG], remaining());
    const { runtimePath: _path, ...runtime } = pins.runtime;
    const inspection = await runner.inspectDockerRunner(
      runtime,
      AbortSignal.timeout(remaining()),
    );
    assert.equal(inspection.available, true);
    assert.equal(inspection.context.image, pins.capsuleImageId);
    assert.equal(inspection.context.engineId, first.ID);
    assert.equal(runner.RUNNER_VERSION, boot.context.runnerVersion);
    port = await openAdmissionPort(remaining);
    writeReceipt('ALUNZA_STANDBY ', {
      event: 'ready',
      bootId: boot.bootId,
      kitManifestSha256: boot.context.kitManifestSha256,
      guestSha256: boot.context.guestSha256,
    });
    const frame = await readAdmission(
      (buf, off, len) => fs.readSync(port, buf, off, len),
      remaining,
    );
    fs.closeSync(port);
    port = undefined;
    admission = bindAdmission(boot, frame, validateRequest);
    const budget = (cleanup = false) => {
      const wall =
        (cleanup
          ? admission.cleanupDeadlineEpochMs
          : admission.normalDeadlineEpochMs) - Date.now();
      assert.ok(wall > 0 && wall <= (cleanup ? 40000 : 30000));
      return Math.min(remaining(), Math.floor(wall));
    };
    const info = await dockerRead('/info', budget());
    assert.equal(info.ID, first.ID);
    const envelope = observedEnvelope(info);
    assert.deepEqual(await dockerRead('/containers/json?all=1', budget()), []);
    const input = runner.executionSchema.parse(JSON.parse(admission.inputJson));
    assert.equal(input.executionId, admission.executionId);
    emit({
      event: 'ready',
      sourceDigest: pins.sourceDigest,
      runtime: runtime.runtime,
      runtimeVersion: runtime.runtimeVersion,
      strategy: 'cold',
      runnerVersion: runner.RUNNER_VERSION,
      nodeVersion: process.version,
      daemonInEnvelope: true,
      supervisorInEnvelope: true,
      envelope,
    });
    const adapter = new runner.DockerAdapter({
      image: pins.capsuleImageId,
      runtime: inspection.context,
      deadlineMs: admission.normalDeadlineEpochMs,
      expectedBoundary: boundary,
      beforeSend: async () => {
        budget();
      },
    });
    const result = await runner.execute(
      input,
      adapter,
      AbortSignal.timeout(budget()),
    );
    emit({ event: 'result', admissions: 1, result });
    assert.deepEqual(
      await dockerRead('/containers/json?all=1', budget(true)),
      [],
    );
    emit({ event: 'clean', containers: 0 });
  } catch (error) {
    if (admission)
      emit({ event: 'failed', code: 'GUEST_PREPARATION_OR_EXECUTION_FAILED' });
    throw error;
  } finally {
    if (port !== undefined) fs.closeSync(port);
    try {
      command('systemctl', ['poweroff', '--no-block'], 1000);
    } catch {
      /* Guardian also removes the guest. */
    }
  }
}

module.exports = { verifyBoot, bindAdmission, readAdmission };
if (require.main === module)
  main().catch(() => {
    process.exitCode = 1;
  });
