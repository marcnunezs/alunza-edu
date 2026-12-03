import { expect, jest, test } from '@jest/globals';
import { randomUUID } from 'node:crypto';
import { mkdtemp, readFile, rm, rmdir, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import { activities, classes } from '../../fixtures/demo/academic.mjs';
import { installSubmitAdmissionBarrier } from '../e2e/submit-admission-fixture.mjs';

test('the TEST gate pauses only a matching real admission, and preserves replay and the original result', async () => {
  const scratch = await mkdtemp(join(tmpdir(), 'alunza-admission-'));
  const hold = join(scratch, 'admission.hold');
  const arrived = join(scratch, 'admission.arrived');
  const reservation = { kind: 'reserved', executionId: randomUUID() };
  const replay = { kind: 'replay' };
  const realAdmit = jest.fn().mockResolvedValue(reservation);
  const repository = { admit: realAdmit };
  installSubmitAdmissionBarrier(repository, join(scratch, 'provider-calls'));
  const classroom = classes[2];
  const activity = activities.find(
    (a) => a.classId === classroom.id && a.state === 'PUBLISHED',
  );
  const args = [
    { actorId: classroom.studentIds[0] },
    activity.id,
    activity.exercises[0].id,
  ];
  let waiting;
  try {
    await writeFile(hold, '', { flag: 'wx' });
    await expect(
      repository.admit({ actorId: randomUUID() }, ...args.slice(1)),
    ).resolves.toBe(reservation);
    await expect(
      repository.admit(args[0], randomUUID(), args[2]),
    ).resolves.toBe(reservation);
    await expect(
      repository.admit(args[0], args[1], randomUUID()),
    ).resolves.toBe(reservation);
    realAdmit.mockResolvedValueOnce(replay);
    await expect(repository.admit(...args)).resolves.toBe(replay);
    await expect(readFile(arrived)).rejects.toMatchObject({ code: 'ENOENT' });
    let delivered = false;
    waiting = repository.admit(...args).then((value) => {
      delivered = true;
      return value;
    });
    // The ID is emitted only after the real method returned its reservation.
    let marker;
    const deadline = Date.now() + 3_000;
    while (Date.now() < deadline && marker !== reservation.executionId) {
      marker = await readFile(arrived, 'utf8').catch((error) => {
        if (error.code !== 'ENOENT') throw error;
      });
      if (marker !== reservation.executionId) await delay(10);
    }
    expect(marker).toBe(reservation.executionId);
    expect(delivered).toBe(false);
    expect(realAdmit).toHaveBeenLastCalledWith(...args);
    await rm(hold);
    await expect(waiting).resolves.toBe(reservation);
    expect(realAdmit).toHaveBeenCalledTimes(5);
  } finally {
    await rm(hold, { force: true });
    await waiting;
    await rm(arrived, { force: true });
    await rmdir(scratch);
  }
});
