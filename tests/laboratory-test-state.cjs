// Keep the mutation-capable test harness independent from copied runtime files.
// Checking a project label alone is insufficient: all destinations must be LAB TEST.
const { integrationMode } = require('../scripts/integration-profile.cjs');

function assertIntegrationTestState(state) {
  assertLaboratoryTestState(state);
  const expected =
    integrationMode() === true
      ? 'alunza-edu-laboratorio-test'
      : 'alunza-edu-laboratorio-verification';
  if (state.projectId !== expected)
    throw new Error(
      'La integración requiere la base desechable del perfil seleccionado.',
    );
}

function assertLaboratoryTestState(state) {
  let target;
  try {
    target = new URL(state?.migrationUrl);
  } catch {
    throw new Error('El fixture exige el destino completo de LAB TEST.');
  }
  if (
    ![
      'alunza-edu-laboratorio-test',
      'alunza-edu-laboratorio-physical-test',
      'alunza-edu-laboratorio-demo',
      'alunza-edu-laboratorio-verification',
    ].includes(state.projectId) ||
    state.authUrl !== 'http://127.0.0.1:18421' ||
    !['postgres:', 'postgresql:'].includes(target.protocol) ||
    target.hostname !== '127.0.0.1' ||
    target.port !== '18422' ||
    target.pathname !== '/postgres' ||
    target.search ||
    target.hash
  )
    throw new Error('El fixture exige el destino completo de LAB TEST.');
}

function assertLinuxVmFixtureState(state) {
  if (state?.projectId !== 'alunza-edu-laboratorio-ryzen-pre') {
    assertLaboratoryTestState(state);
    return;
  }
  const target = new URL(state.migrationUrl);
  if (
    state.authUrl !== 'http://127.0.0.1:22421' ||
    !['postgres:', 'postgresql:'].includes(target.protocol) ||
    target.hostname !== '127.0.0.1' ||
    target.port !== '22422' ||
    target.pathname !== '/postgres' ||
    target.search ||
    target.hash
  )
    throw new Error(
      'El fixture requiere la BD y el Auth del ensayo Linux aislado.',
    );
}

module.exports = {
  assertLaboratoryTestState,
  assertIntegrationTestState,
  assertLinuxVmFixtureState,
};
