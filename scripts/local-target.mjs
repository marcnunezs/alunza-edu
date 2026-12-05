import { createHash } from 'node:crypto';
import { realpathSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

// Fixed laboratory destinations. Never accept the original repository's ports
// or Docker identities when operating this independent copy.
function target(values) {
  // Supabase CLI 2.101 truncates project_id at 40 characters before naming
  // Docker resources. A changed ID would point our status checks elsewhere.
  if (
    typeof values.projectId !== 'string' ||
    !/^[a-z0-9][a-z0-9_.-]{0,39}$/.test(values.projectId)
  )
    throw new Error('LOCAL_PROJECT_ID_INVALID');
  return Object.freeze({
    ...values,
    apiUrl: `http://127.0.0.1:${values.apiPort}`,
    authUrl: `http://127.0.0.1:${values.authPort}`,
    webUrl: `http://127.0.0.1:${values.webPort}`,
    mailUrl: `http://127.0.0.1:${values.mailPort}`,
  });
}

export const developmentTarget = target({
  test: false,
  projectId: 'alunza-edu-laboratorio',
  networkName: 'alunza-laboratorio-local',
  apiPort: 4200,
  webPort: 3200,
  authPort: 17421,
  dbPort: 17422,
  shadowPort: 17420,
  studioPort: 17423,
  mailPort: 17424,
});
export const testTarget = target({
  test: true,
  projectId: 'alunza-edu-laboratorio-test',
  networkName: 'alunza-laboratorio-test-local',
  apiPort: 4300,
  webPort: 3300,
  authPort: 18421,
  dbPort: 18422,
  shadowPort: 18420,
  studioPort: 18423,
  mailPort: 18424,
});
// Separate Docker identities preserve the previous physical campaign's volumes.
// Ports remain the fixed, loopback-only TEST destinations; both stacks cannot run
// concurrently on the same host. Selecting this target must be explicit.
export const physicalTestTarget = target({
  ...testTarget,
  physicalTest: true,
  projectId: 'alunza-edu-laboratorio-physical-test',
  networkName: 'alunza-laboratorio-physical-test-local',
});
export const localDemoTarget = target({
  ...testTarget,
  localDemo: true,
  projectId: 'alunza-edu-laboratorio-demo',
  networkName: 'alunza-laboratorio-demo-local',
});
export const localVerificationTarget = target({
  ...testTarget,
  localVerification: true,
  projectId: 'alunza-edu-laboratorio-verification',
  networkName: 'alunza-laboratorio-verification-local',
});
// A fresh delivery checkout can run its own reproduction without reusing the
// volumes or the signing state of an earlier rehearsal on the same laptop.
const selectedInstance =
  process.env.ALUNZA_REPRODUCTION_INSTANCE ?? 'reproduction';
if (
  !['reproduction', 'entrega', 'paquete', 'paquete-paralelo'].includes(
    selectedInstance,
  )
)
  throw new Error('LOCAL_REPRODUCTION_INSTANCE_INVALID');
// A second installation on this host has its own ports, network and volumes.
const parallelPackage = selectedInstance === 'paquete-paralelo';
function packageInstance(prefix) {
  const path = realpathSync(fileURLToPath(new URL('../', import.meta.url)));
  const canonical = process.platform === 'win32' ? path.toLowerCase() : path;
  return (
    prefix + createHash('sha256').update(canonical).digest('hex').slice(0, 12)
  );
}
const reproductionInstance = parallelPackage
  ? packageInstance('zip-')
  : selectedInstance === 'paquete'
    ? packageInstance('pkg-')
    : selectedInstance;
export const localReproductionTarget = target({
  test: true,
  localReproduction: true,
  projectId: `alunza-edu-laboratorio-${reproductionInstance}`,
  networkName: `alunza-laboratorio-${reproductionInstance}-local`,
  apiPort: parallelPackage ? 4370 : 4360,
  webPort: parallelPackage ? 3370 : 3360,
  authPort: parallelPackage ? 27421 : 23421,
  dbPort: parallelPackage ? 27422 : 23422,
  shadowPort: parallelPackage ? 27420 : 23420,
  studioPort: parallelPackage ? 27423 : 23423,
  mailPort: parallelPackage ? 27424 : 23424,
});
export const evaluationTarget = target({
  test: false,
  evaluation: true,
  projectId: 'alunza-edu-laboratorio-eval',
  networkName: 'alunza-laboratorio-eval-local',
  apiPort: 4400,
  operationsPort: 4401,
  webPort: 3400,
  authPort: 19421,
  dbPort: 19422,
  shadowPort: 19420,
  studioPort: 19423,
  mailPort: 19424,
});
export const localAiTarget = target({
  test: false,
  evaluation: true,
  localAi: true,
  projectId: 'alunza-edu-laboratorio-local-ai',
  networkName: 'alunza-laboratorio-local-ai',
  apiPort: 4460,
  operationsPort: 4461,
  webPort: 3460,
  authPort: 26421,
  dbPort: 26422,
  shadowPort: 26420,
  studioPort: 26423,
  mailPort: 26424,
});
export const submitVerificationTarget = target({
  test: true,
  submitVerification: true,
  projectId: 'alunza-edu-laboratorio-submit',
  networkName: 'alunza-laboratorio-submit-local',
  apiPort: 4350,
  webPort: 3350,
  authPort: 21421,
  dbPort: 21422,
  shadowPort: 21420,
  studioPort: 21423,
  mailPort: 21424,
});
export const submitVerificationWorkspaceDirectory =
  '.local/lab-submit-verification-workspace';
export const privateVmTarget = target({
  test: true,
  privateVm: true,
  projectId: 'alunza-edu-laboratorio-ryzen-pre',
  networkName: 'alunza-laboratorio-ryzen-pre-local',
  apiPort: 4450,
  webPort: 3450,
  authPort: 22421,
  dbPort: 22422,
  shadowPort: 22420,
  studioPort: 22423,
  mailPort: 22424,
});
export const testWorkspaceDirectory = '.local/lab-integration-workspace';
export const evaluationWorkspaceDirectory = '.local/lab-evaluation-workspace';
export const localAiWorkspaceDirectory = '.local/lab-local-ai-workspace';
export const localDemoWorkspaceDirectory = '.local/lab-demo-workspace';
export const localVerificationWorkspaceDirectory =
  '.local/lab-verification-workspace';
export const localReproductionWorkspaceDirectory =
  '.local/lab-reproduction-workspace';

export function targetFor(ctx) {
  if (ctx?.localAi === true && ctx.evaluation !== true)
    throw new Error('El perfil local de IA requiere su destino de evaluación.');
  if (
    [
      'physicalTest',
      'evaluation',
      'localDemo',
      'localVerification',
      'localReproduction',
      'submitVerification',
      'privateVm',
    ].filter((key) => ctx?.[key] === true).length > 1
  )
    throw new Error('No se pueden combinar destinos del laboratorio.');
  if (ctx?.localDemo === true) return localDemoTarget;
  if (ctx?.localReproduction === true) return localReproductionTarget;
  if (ctx?.privateVm === true) return privateVmTarget;
  if (ctx?.submitVerification === true) return submitVerificationTarget;
  if (ctx?.localVerification === true) return localVerificationTarget;
  if (ctx?.localAi === true) return localAiTarget;
  return ctx?.physicalTest === true
    ? physicalTestTarget
    : ctx?.evaluation === true
      ? evaluationTarget
      : ctx?.test === true
        ? testTarget
        : developmentTarget;
}

export function assertLocalTarget(ctx) {
  const expected = targetFor(ctx);
  if (
    (ctx?.physicalTest === true && ctx?.evaluation === true) ||
    Object.entries(expected).some(([key, value]) => ctx?.[key] !== value)
  )
    throw new Error('El contexto no pertenece al laboratorio local aislado.');
}

export function assertRuntimeTarget(state, expected) {
  const database = new URL(state?.migrationUrl);
  if (
    ![
      developmentTarget,
      testTarget,
      physicalTestTarget,
      localDemoTarget,
      localVerificationTarget,
      localReproductionTarget,
      submitVerificationTarget,
      privateVmTarget,
      evaluationTarget,
      localAiTarget,
    ].includes(expected) ||
    state.projectId !== expected.projectId ||
    state.authUrl !== expected.authUrl ||
    !['postgresql:', 'postgres:'].includes(database.protocol) ||
    !['127.0.0.1', 'localhost'].includes(database.hostname) ||
    database.port !== String(expected.dbPort) ||
    database.pathname !== '/postgres' ||
    database.search ||
    database.hash
  )
    throw new Error(
      'El estado no corresponde al destino aislado del laboratorio.',
    );
}
