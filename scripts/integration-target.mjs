import {
  localVerificationTarget,
  localVerificationWorkspaceDirectory,
  testTarget,
  testWorkspaceDirectory,
} from './local-target.mjs';
import profiles from './integration-profile.cjs';

export const integrationMode = profiles.integrationMode();
export const integrationTarget =
  integrationMode === true ? testTarget : localVerificationTarget;
export const integrationWorkspace =
  integrationMode === true
    ? testWorkspaceDirectory
    : localVerificationWorkspaceDirectory;
