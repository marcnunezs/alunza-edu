import { randomUUID } from 'node:crypto';
import { jest } from '@jest/globals';
import {
  localDemoTarget,
  localReproductionTarget,
  submitVerificationTarget,
  testTarget,
} from '../../scripts/local-target.mjs';
import {
  operationsFaultFile,
  operationsHelpControl,
} from '../local-operations-fault.mjs';

test.each([localDemoTarget, localReproductionTarget, testTarget])(
  'refuses to activate the test switch for $projectId',
  (target) => {
    expect(() => operationsFaultFile(target, randomUUID())).toThrow(
      'OPERATIONS_FAULT_WRONG_TARGET',
    );
  },
);

test('a run ID cannot supply a path or address', () => {
  for (const unsafe of ['', '../another-file', 'https://example.invalid/fault'])
    expect(() => operationsFaultFile(submitVerificationTarget, unsafe)).toThrow(
      'OPERATIONS_FAULT_INVALID_RUN',
    );
});

test('each disposable run checks only its own switch and keeps evidence and embedding lookups available', () => {
  const runId = randomUUID();
  const probe = jest.fn().mockReturnValueOnce(true).mockReturnValueOnce(false);
  const control = operationsHelpControl(submitVerificationTarget, runId, probe);
  expect(control()).toBeNull();
  expect(probe).not.toHaveBeenCalled();
  const attempt = randomUUID();
  expect(control(attempt)).toEqual({ scenario: 'generation-unavailable' });
  expect(control(attempt)).toBeNull();
  expect(probe.mock.calls).toEqual(
    Array(2).fill([operationsFaultFile(submitVerificationTarget, runId)]),
  );
});
