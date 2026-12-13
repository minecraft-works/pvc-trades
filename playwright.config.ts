import { defineConfig, devices } from '@playwright/test';
import { defineBddConfig, cucumberReporter } from 'playwright-bdd';

// Configure BDD test generation
const bddTestDir = defineBddConfig({
    featuresRoot: './features',
    steps: './features/steps/*.ts',
    // Skip scenarios tagged @skip, and @wip ones (behaviour still to build: they may lack steps)
    tags: 'not @skip and not @wip',
});

// Each worktree can run its own dev server: PORT=5199 npm run test:e2e
const PORT = Number(process.env.PORT ?? 5173);
const BASE_URL = `http://localhost:${String(PORT)}/pvc-trades/`;

// E2E_PREVIEW=1 tests a build (mode `e2e`: production code plus the test hooks)
// served by `vite preview`, closer to what is deployed than the dev server.
// It builds into its own directory so it never ends up in dist/.
const PREVIEW = process.env.E2E_PREVIEW === '1';
const PREVIEW_DIR = 'dist-e2e';
const DEV_SERVER = `npm run dev -- --port ${String(PORT)} --strictPort`;
const PREVIEW_SERVER = `npx vite build --mode e2e --outDir ${PREVIEW_DIR} --emptyOutDir --logLevel warn`
    + ` && npx vite preview --outDir ${PREVIEW_DIR} --port ${String(PORT)} --strictPort`;

export default defineConfig({
    // BDD tests have their own testDir, regular tests use 'tests' dir
    testDir: bddTestDir,
    testMatch: '**/*.spec.js',
    fullyParallel: true,
    forbidOnly: !!process.env.CI,
    retries: process.env.CI ? 2 : 0,
    
    reporter: [
        ['list'],
        ['html', { open: 'never' }],
        ['json', { outputFile: 'reports/playwright-results.json' }],
        cucumberReporter('html', { 
            outputFile: 'reports/cucumber-report.html',
            externalAttachments: true,
        }),
    ],
    
    use: {
        baseURL: BASE_URL,
        // Recording every test costs time; a retry (CI) records the second attempt
        trace: 'on-first-retry',
        video: 'on-first-retry',
        screenshot: 'only-on-failure',
        // A service worker (e2e builds register one) would answer requests that page.route mocks;
        // tests/pwa.spec.ts runs with it (playwright.pwa.config.ts)
        serviceWorkers: 'block',
    },

    // Store visual regression baselines in a tracked directory (not .features-gen which is gitignored)
    snapshotPathTemplate: 'features/__snapshots__/{arg}-{projectName}-{platform}{ext}',

    projects: [
        {
            name: 'chromium',
            use: { ...devices['Desktop Chrome'] },
        },
        {
            name: 'chromium-spec',
            testDir: './tests',
            testMatch: '**/*.spec.ts',
            // pwa.spec.ts has its own config (a build); builds do register a service worker
            testIgnore: PREVIEW ? ['**/pwa.spec.ts', '**/service-worker-unregistered.spec.ts'] : '**/pwa.spec.ts',
            use: { ...devices['Desktop Chrome'] },
        },
    ],

    // Start the dev server (or build and preview) before running tests
    webServer: {
        command: PREVIEW ? PREVIEW_SERVER : DEV_SERVER,
        url: BASE_URL,
        // A dev server already running on the port would silently replace the preview
        reuseExistingServer: !process.env.CI && !PREVIEW,
        timeout: PREVIEW ? 180_000 : 30_000,
    },
});
