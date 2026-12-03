const { defineConfig } = require('cypress');

// Desde la raíz, con las dependencias instaladas y los contratos compilados:
// $env:NEXT_PUBLIC_API_BASE_URL = 'http://127.0.0.1:3387'
// $env:NEXT_PUBLIC_SUPABASE_URL = $env:NEXT_PUBLIC_API_BASE_URL
// $env:NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY = 'sb_publishable_browser_fixture_only'
// node node_modules/next/dist/bin/next dev apps/web --turbopack --hostname 127.0.0.1 --port 3387
// En otra terminal:
// npx cypress run --browser chrome --config-file tests/e2e/role-tour/cypress.config.cjs
module.exports = defineConfig({
  video: false,
  screenshotOnRunFailure: false,
  trashAssetsBeforeRuns: false,
  defaultCommandTimeout: 15000,
  retries: 0,
  e2e: {
    baseUrl: 'http://127.0.0.1:3387',
    specPattern: 'tests/e2e/role-tour/*.cy.ts',
    supportFile: false,
  },
});
