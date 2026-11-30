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
                path: '^src/(main\\.ts|dialogs|favorites|rendering|cart|navigation|dashboard|map)/',
                pathNot: '(map-math|dashboard-data)\\.ts$'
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
        }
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
