/* eslint @typescript-eslint/no-require-imports: "off" */
const { defineConfig } = require('cypress');
module.exports = defineConfig({
  video: false,
  screenshotOnRunFailure: false,
  trashAssetsBeforeRuns: false,
  reporter: 'dot',
  retries: 0,
  defaultCommandTimeout: 20000,
  e2e: {
    baseUrl: 'http://127.0.0.1:3330',
    specPattern: 'tests/e2e/local-recovery/roles.cy.ts',
    supportFile: false,
    testIsolation: true,
    setupNodeEvents(on, config) {
      const fixture = JSON.parse(
        process.env.ALUNZA_RECOVERY_BROWSER_FIXTURE || 'null',
      );
      const password = process.env.ALUNZA_RECOVERY_BROWSER_PASSWORD;
      if (
        config.baseUrl !== 'http://127.0.0.1:3330' ||
        !/^alunza-recovery-[0-9a-f]{12}$/.test(fixture?.projectId ?? '') ||
        !password
      ) {
        throw new Error('LOCAL_RECOVERY_BROWSER_TARGET_REQUIRED');
      }
      config.env.fixturePassword = password;
      on('task', { 'recovery:history': () => fixture });
      return config;
    },
  },
});
