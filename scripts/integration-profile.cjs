function integrationMode(profile = process.env.ALUNZA_TEST_PROFILE) {
  if (!profile) return true;
  if (profile === 'local-verification') return profile;
  throw new Error('Perfil de pruebas local no admitido.');
}

module.exports = { integrationMode };
