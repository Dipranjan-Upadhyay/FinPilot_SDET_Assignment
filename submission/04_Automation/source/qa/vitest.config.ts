import { defineConfig } from 'vitest/config';

// Live black-box suite: needs API on QA_API_URL (default http://localhost:3001/api/v1)
// and a freshly seeded DB (pnpm --filter @finpilot/qa reset-db).
export default defineConfig({
  test: {
    include: ['api/**/*.test.ts'],
    fileParallelism: false,          // shared DB + global rate limit (100 req/min)
    testTimeout: 180_000,
    hookTimeout: 180_000,
    reporters: ['default', 'junit', 'json'],
    outputFile: { junit: 'reports/api-junit.xml', json: 'reports/api-results.json' },
  },
});
