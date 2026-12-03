import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  submitVerificationTarget,
  submitVerificationWorkspaceDirectory,
} from '../scripts/local-target.mjs';

// Both the switch writer and the TEST provider derive the same private path
// from a fixed local destination and an opaque run ID. No HTTP control surface.
export function operationsFaultFile(target, runId) {
  assert.equal(
    target,
    submitVerificationTarget,
    'OPERATIONS_FAULT_WRONG_TARGET',
  );
  assert.match(
    runId,
    /^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/,
    'OPERATIONS_FAULT_INVALID_RUN',
  );
  return join(
    fileURLToPath(new URL('../', import.meta.url)),
    submitVerificationWorkspaceDirectory,
    '.local',
    `operations-generation-${runId}`,
  );
}

export function operationsHelpControl(target, runId, isPresent = existsSync) {
  const path = operationsFaultFile(target, runId);
  return (attemptId) =>
    attemptId && isPresent(path)
      ? { scenario: 'generation-unavailable' }
      : null;
}
