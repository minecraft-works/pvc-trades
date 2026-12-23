import { defineConfig } from 'vitest/config';

import { listIsolatedPageTests, listMeasuredFiles } from './scripts/test-convention.ts';

const root = import.meta.dirname;
const isolatedPageTests = listIsolatedPageTests(root);

/** Pure code the game mod mirrors or the Workers bundle: nearly every line is tested */
const CORE_LINES = { lines: 95 };

export default defineConfig({
    test: {
        exclude: ['tests/**', 'node_modules/**'],
        // ADR-053: the page's pure tests share their workers and loaded modules, which halves the
        // run. A test that mocks modules or changes globals (test-convention.ts finds them), and the
        // Workers' and scripts' tests (stubbed fetch, D1, Durable Objects), get a fresh one per file.
        projects: [
            {
                extends: true,
                test: {
                    name: 'pure',
                    include: ['src/**/*.test.ts', 'tools/**/*.test.ts'],
                    exclude: ['tests/**', 'node_modules/**', ...isolatedPageTests],
                    isolate: false,
                    pool: 'threads'
                }
            },
            {
                extends: true,
                test: {
                    name: 'isolated',
                    include: ['workers/**/*.test.ts', 'scripts/**/*.test.ts', ...isolatedPageTests]
                }
            }
        ],
        coverage: {
            provider: 'v8',
            reporter: ['text', 'json-summary'],
            // By convention, not by a list (scripts/test-convention.ts): browser-tested modules and
            // command-line scripts are left out, unless they have a unit test of their own
            include: listMeasuredFiles(root),
            thresholds: {
                statements: 88,
                branches: 83,
                functions: 87,
                lines: 89,
                'src/routing/**': CORE_LINES,
                'src/cart/{static-route,cart-order,route-order,route-text,shopping-list,share-*,cart-restore}.ts': CORE_LINES,
                'src/sync/{sync-entries,sync-engine,sync-client,sync-dialog-state}.ts': CORE_LINES,
                'src/contracts/**': CORE_LINES
            }
        }
    }
});
