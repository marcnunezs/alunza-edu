import { fileURLToPath } from 'node:url';
import {
  dashboardTimingEnvironment,
  validatePublicEnvironment,
} from './config/public-environment.mjs';

validatePublicEnvironment(process.env);
if (
  process.env.ALUNZA_LOCAL_DEMO_BUILD === '1' &&
  (process.env.ALUNZA_E2E_BUILD === '1' ||
    process.env.ALUNZA_LOCAL_VERIFICATION_BUILD === '1')
)
  throw new Error('Los perfiles de compilación web no pueden combinarse.');

/** @type {import('next').NextConfig} */
const nextConfig = {
  // Repository guidance lives in the root AGENTS.md; avoid generated duplicates.
  agentRules: false,
  // E2E builds are isolated from the developer's normal .next output.
  distDir:
    process.env.ALUNZA_LOCAL_DEMO_BUILD === '1'
      ? '.next-local-demo'
      : process.env.ALUNZA_LOCAL_VERIFICATION_BUILD === '1'
        ? '.next-local-verification'
        : process.env.ALUNZA_E2E_BUILD === '1'
          ? '.next-e2e'
          : '.next',
  env: dashboardTimingEnvironment(process.env),
  // The native profiles use next start and the installed lockfile. Only the
  // Docker image needs a second copy of its runtime dependencies.
  ...(process.env.ALUNZA_LOCAL_DEMO_BUILD === '1' ||
  process.env.ALUNZA_LOCAL_VERIFICATION_BUILD === '1'
    ? {}
    : { output: 'standalone' }),
  outputFileTracingRoot: fileURLToPath(new URL('../..', import.meta.url)),
  transpilePackages: ['@alunza/contracts'],
  poweredByHeader: false,
  async headers() {
    return [
      {
        source: '/:path*',
        headers: [
          { key: 'X-Content-Type-Options', value: 'nosniff' },
          { key: 'Referrer-Policy', value: 'no-referrer' },
          { key: 'X-Frame-Options', value: 'DENY' },
        ],
      },
    ];
  },
};

export default nextConfig;
