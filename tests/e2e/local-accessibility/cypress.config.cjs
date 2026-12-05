/* eslint @typescript-eslint/no-require-imports: "off" */
const { defineConfig } = require('cypress');
const { writeFileSync } = require('node:fs');
const { dirname, resolve } = require('node:path');

module.exports = defineConfig({
  video: false,
  screenshotOnRunFailure: false,
  trashAssetsBeforeRuns: false,
  retries: 0,
  defaultCommandTimeout: 20000,
  reporter: 'dot',
  e2e: {
    baseUrl: 'http://127.0.0.1:3300',
    specPattern: 'tests/e2e/local-accessibility/roles.cy.ts',
    supportFile: false,
    testIsolation: true,
    setupNodeEvents(on, config) {
      const report = process.env.ALUNZA_A11Y_REPORT;
      if (
        ![
          'http://127.0.0.1:3300',
          'http://127.0.0.1:3360',
          'http://127.0.0.1:3370',
        ].includes(config.baseUrl) ||
        !report ||
        dirname(resolve(report)) !==
          resolve(config.projectRoot, '.local/reports/entrega-accesibilidad')
      ) {
        throw new Error(
          'Ejecuta node scripts/local-accessibility.mjs para comprobar la DEMO.',
        );
      }
      const observations = [];
      on('task', {
        'accessibility:observe'(entry) {
          observations.push(entry);
          writeFileSync(report, JSON.stringify(observations), { mode: 0o600 });
          return null;
        },
      });
      return config;
    },
  },
});
