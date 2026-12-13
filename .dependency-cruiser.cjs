/** @type {import('dependency-cruiser').IConfiguration} */
module.exports = {
    forbidden: [
        // Pure library must not import DOM modules
        {
            name: 'library-no-dom',
            comment: 'library.ts must not import DOM/UI modules (pure functions only)',
            severity: 'error',
            from: { path: '^src/library\\.ts$' },
            to: {
                path: '^src/(main\\.ts|dialogs|favorites|rendering|cart|                navigation|map)/',
                                pathNot: '(map-math|worlds)\\.ts$'
            }
        },
        // Stores must not import dialog/UI modules
        {
            name: 'stores-no-ui',
            comment: 'Store modules must not import UI/dialog modules',
            severity: 'error',
            from: { path: '^src/stores/' },
            to: { path: '^src/(dialogs|favorites|rendering|cart)/' }
        },
        // Valuation runs in Node too (scripts/history-snapshot.ts): only the config stores, imported directly
        {
            name: 'valuation-no-ui-stores',
            comment: 'src/valuation/ may only import the config stores, directly (not the stores barrel)',
            severity: 'error',
            from: { path: '^src/valuation/', pathNot: '\\.test\\.ts$' },
            to: {
                path: '^src/stores/',
                pathNot: '^src/stores/(config|core-blocks|block-conversions)-store\\.ts$'
            }
        },
        // Telemetry code must not be able to reach names, queries or the URL state
        {
            name: 'telemetry-no-stores',
            comment: 'src/telemetry/ must not import stores, data-loader or search: it cannot reach names or queries',
            severity: 'error',
            from: { path: '^src/telemetry/' },
            to: { path: '^src/(stores|data-loader|search)/' }
        },
        // No importing from main.ts (it's the entry point)
        {
            name: 'no-import-main',
            comment: 'No module should import from main.ts (it is the entry point)',
            severity: 'error',
            from: { pathNot: '^src/main\\.ts$' },
            to: { path: '^src/main\\.ts$' }
        },
        // No circular dependencies
        {
            name: 'no-circular',
            comment: 'Circular dependencies create coupling and must be eliminated',
            severity: 'error',
            from: {},
            to: { circular: true }
        },
        // No importing test files from production code
        {
            name: 'no-test-imports',
            comment: 'Production code must not import test files',
            severity: 'error',
            from: { pathNot: '\\.(test|spec)\\.ts$' },
            to: { path: '\\.(test|spec)\\.ts$' }
        },
        // No importing node_modules not in package.json
        {
            name: 'no-orphan-deps',
            comment: 'Do not import packages not listed in package.json',
            severity: 'error',
            from: {},
            to: {
                dependencyTypes: ['npm-no-pkg', 'npm-unknown']
            }
        },
        // The service worker is its own bundle (ADR-026): its helpers stay out of the app
        {
            name: 'sw-isolated',
            comment: 'Only src/pwa/service-worker.ts (and tests) may import src/pwa/sw-*.ts; nothing imports service-worker.ts',
            severity: 'error',
            from: { pathNot: '^src/pwa/(service-worker\\.ts|sw-[^/]+\\.ts)$' },
            to: { path: '^src/pwa/(service-worker|sw-[^/]+)\\.ts$', pathNot: '\\.test\\.ts$' }
        },
        // The service worker and its helpers run without the page: no DOM, stores or UI
        {
            name: 'sw-pure',
            comment: 'src/pwa/service-worker.ts and sw-*.ts may only import sw-*.ts and src/constants.ts',
            severity: 'error',
            from: { path: '^src/pwa/(service-worker|sw-[^/]+)\\.ts$', pathNot: '\\.test\\.ts$' },
            to: { pathNot: '^src/(pwa/sw-[^/]+|constants)\\.ts$' }
        },
        // ---- BEGIN contracts (ADR-051) ----
        // The contracts are what the Workers, the scripts and the game mod share: pure, and nothing else of the app
        {
            name: 'contracts-only-contracts',
            comment: 'src/contracts/ may only import src/contracts/ and packages (ADR-051)',
            severity: 'error',
            from: { path: '^src/contracts/' },
            to: { pathNot: '^(src/contracts/|node_modules/)', dependencyTypesNot: ['core'] }
        },
        // A Worker bundles what it imports: only the contracts, and the pure modules listed here (tests)
        {
            name: 'workers-only-contracts',
            comment: 'workers/ may import from src/ only src/contracts/, src/map/player-schema.ts and src/history/price-trend.ts (ADR-051)',
            severity: 'error',
            from: { path: '^workers/' },
            to: { path: '^src/', pathNot: '^src/(contracts/[^/]+|map/player-schema|history/price-trend)\\.ts$' }
        }
        // ---- END contracts ----
    ],
    options: {
        doNotFollow: {
            path: 'node_modules'
        },
        tsPreCompilationDeps: true,
        tsConfig: {
            fileName: './tsconfig.json'
        },
        enhancedResolveOptions: {
            exportsFields: ['exports'],
            conditionNames: ['import', 'require', 'node', 'default']
        },
        reporterOptions: {
            text: {
                highlightFocused: true
            }
        }
    }
};
