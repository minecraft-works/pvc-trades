import { defineConfig, devices } from '@playwright/test';

// The service worker only exists in a build (ADR-026), so these tests run against
// `vite preview` of a build in mode `e2e` (production code plus the test hooks),
// built into its own directory. PORT=5231 npm run test:e2e:pwa
const PORT = Number(process.env.PORT ?? 4174);
const BASE_URL = `http://localhost:${String(PORT)}/pvc-trades/`;
const OUT_DIR = 'dist-pwa';

export default defineConfig({
    testDir: './tests',
    testMatch: 'pwa.spec.ts',
    fullyParallel: true,
    forbidOnly: !!process.env.CI,
    retries: process.env.CI ? 2 : 0,
    reporter: [['list'], ['html', { open: 'never', outputFolder: 'playwright-report-pwa' }]],
    use: {
        baseURL: BASE_URL,
        serviceWorkers: 'allow',
        trace: 'on-first-retry',
        screenshot: 'only-on-failure',
    },
    projects: [
        {
            name: 'pwa',
            use: { ...devices['Desktop Chrome'] },
        },
    ],
    webServer: {
        command: `npx vite build --mode e2e --outDir ${OUT_DIR} --emptyOutDir --logLevel warn`
            + ` && npx vite preview --outDir ${OUT_DIR} --port ${String(PORT)} --strictPort`,
        url: BASE_URL,
        reuseExistingServer: false,
        timeout: 180_000,
    },
});
