// Files of the feature folders that mix UI and pure code (ADR-052). A folder listed with `pure` is UI
// except those files (a new file counts as UI until it is listed); one listed with `ui` is pure except
// those. Pure means no DOM, no fetch and no stores: Workers, scripts and other pure modules may use it.
const MIXED_FOLDERS = {
    map: {
        pure: [
            'dot-groups', 'dual-map-sync', 'gesture-math', 'level-switcher', 'map-camera', 'map-context-actions', 'map-layers', 'map-math', 'map-view-entry', 'placed-expand', 'player-labels', 'player-presence',
            'player-schema', 'result-shops', 'tile-layout', 'tile-pyramid', 'tile-types', 'worlds'
        ]
    },
    cart: {
        pure: [
            'cart-item', 'cart-order', 'cart-restore', 'route-order', 'route-text', 'share-codec',
            'share-limits',
            'share-resolve', 'shopping-list', 'static-route', 'stop-availability'
        ]
    },
    bulk: {
        pure: [
            'bulk-item', 'bulk-lots', 'bulk-piles', 'bulk-plan', 'bulk-rates', 'bulk-sell', 'bulk-sell-summary',
            'bulk-summary', 'bulk-variants', 'cheaper-cart', 'cheaper-cart-summary'
        ]
    },
    'map-art': {
        pure: [
            'map-art-arrange-model', 'map-art-download', 'map-art-grouping', 'map-art-index', 'map-art-page-state', 'map-art-paint-queue', 'map-art-sales', 'map-art-seriation',
            'map-art-signature', 'map-art-similarity', 'map-art-sort', 'map-art-stacks', 'map-art-twins', 'map-colors'
        ]
    },
    favorites: { pure: ['favorite-item'] },
    bookmarks: { pure: ['bookmark-item'] },
    sync: { pure: ['sync-client', 'sync-engine', 'sync-entries', 'sync-protocol'] },
    search: { ui: ['index', 'search-sort'] }
};

// UI folders: everything in them touches the DOM or wires the page
const UI_FOLDERS = ['app', 'dialogs', 'navigation', 'quick-search', 'rendering'];
// Pure folders: nothing in them touches the DOM
const PURE_FOLDERS = ['routing', 'valuation', 'views'];

const anyOf = (names) => `(${names.join('|')})\\.ts$`;

/** The UI files of a mixed folder, as a path regex */
function mixedUi(folder) {
    const { pure, ui } = MIXED_FOLDERS[folder];
    return pure === undefined ? `^src/${folder}/${anyOf(ui)}` : `^src/${folder}/(?!${anyOf(pure)})`;
}

/** The pure files of a mixed folder, as a path regex */
function mixedPure(folder) {
    const { pure, ui } = MIXED_FOLDERS[folder];
    return pure === undefined ? `^src/${folder}/(?!${anyOf(ui)})` : `^src/${folder}/${anyOf(pure)}`;
}

// Code that touches the DOM, the page or its wiring
const UI_PATHS = [
    '^src/main\\.ts$',
    `^src/(${UI_FOLDERS.join('|')})/`,
    ...Object.keys(MIXED_FOLDERS).map(mixedUi)
];
// Pure code: it must not reach the UI
const PURE_PATHS = [
    '^src/library\\.ts$',
    `^src/(${PURE_FOLDERS.join('|')})/`,
    ...Object.keys(MIXED_FOLDERS).map(mixedPure)
];
// The shop data pipeline (ADR-032): what the shop data worker runs, and the scripts too
const PIPELINE_PATH = '^src/data-loader/(shop-pipeline|shop-worker-protocol|shop-data-schema|shop-data\\.worker)\\.ts$';

/**
 * A feature folder's UI is private: other code imports it statically only through its entry modules,
 * each only from the importers listed (today's set: the lazy chunks that load them). Dynamic and
 * type-only imports are allowed: they keep the code out of the importer's chunk (ADR-021).
 */
function featureBoundary(folder, entries) {
    const inFolder = `^src/${folder}/`;
    const staticOnly = { dynamic: false, dependencyTypesNot: ['type-only'] };
    const names = Object.keys(entries);
    return [
        {
            name: `${folder}-ui-private`,
            comment: `The UI of src/${folder}/ is private: import it through ${names.join(', ')} or with import()`,
            severity: 'error',
            from: { path: '^src/', pathNot: inFolder },
            to: { path: mixedUi(folder), pathNot: `${inFolder}${anyOf(names)}`, ...staticOnly }
        },
        ...names.map((name) => ({
            name: `${folder}-entry-${name}`,
            comment: `src/${folder}/${name}.ts is statically imported only by ${entries[name].join(', ')}`,
            severity: 'error',
            from: {
                path: '^src/',
                pathNot: [inFolder, ...entries[name].map((importer) => `^${importer.replaceAll('.', '\\.')}$`)]
            },
            to: { path: `${inFolder}${anyOf([name])}`, ...staticOnly }
        }))
    ];
}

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
                path: '^src/(main\\.ts$|(dialogs|favorites|rendering|cart|navigation|map)/)',
                pathNot: '(map-math|worlds)\\.ts$'
            }
        },
        // Pure modules run in the shop data worker, Node scripts and Workers: no DOM, no page wiring
        {
            name: 'pure-no-ui',
            comment: 'Pure modules (library.ts, valuation, routing and the pure files of the mixed folders) must not import UI code',
            severity: 'error',
            from: { path: PURE_PATHS },
            to: { path: UI_PATHS }
        },
        // Workers and scripts run without a page: they reach only pure code, not even through another module
        {
            name: 'workers-scripts-no-ui',
            comment: 'workers/ and scripts/ must not reach src UI code, directly or through another module',
            severity: 'error',
            from: { path: '^(workers|scripts)/' },
            to: { path: UI_PATHS, reachable: true }
        },
        // Workers have no localStorage and no config file: no stores, not even through another module
        {
            name: 'workers-no-stores',
            comment: 'workers/ must not reach src/stores/, directly or through another module',
            severity: 'error',
            from: { path: '^workers/' },
            to: { path: '^src/stores/', reachable: true }
        },
        // The scripts run the pipeline and the valuation in Node with settings read from public/
        // (scripts/pipeline/pipeline-settings.ts): no stores, not even through another module
        {
            name: 'scripts-no-stores',
            comment: 'scripts/ must not reach src/stores/, directly or through another module (tests may set them up)',
            severity: 'error',
            from: { path: '^scripts/', pathNot: '\\.test\\.ts$' },
            to: { path: '^src/stores/', reachable: true }
        },
        // The newer feature folders are reached through their lazy entries (ADR-021)
        ...featureBoundary('map-art', {
            'map-art-marks': ['src/app/search-setup.ts', 'src/app/trade-rows.ts', 'src/rendering/trade-renderer.ts'],
            'map-art-page-loader': ['src/app/history-lazy.ts'],
            'map-art-rows': ['src/app/history-lazy.ts']
        }),
        ...featureBoundary('bulk', { 'bulk-dialog': ['src/app/bulk-trade-dialog.ts'] }),
        ...featureBoundary('sync', {
            'sync-dialog': ['src/app/sync-lazy.ts'],
            'sync-service': ['src/app/sync-lazy.ts']
        }),
        // Stores must not import dialog/UI modules
        {
            name: 'stores-no-ui',
            comment: 'Store modules must not import UI code (UI_PATHS: the UI folders and the UI files of the mixed ones)',
            severity: 'error',
            from: { path: '^src/stores/' },
            to: { path: UI_PATHS }
        },
        // Pure code and the shop data pipeline run in the shop data worker, Node scripts and Workers:
        // they are given their settings (src/valuation/valuation-settings.ts) and never read a store
        {
            name: 'pure-no-stores',
            comment: 'Pure modules (library.ts, valuation, routing, the pure files of the mixed folders) and the shop '
                + 'data pipeline must not reach src/stores/: they take their settings as a parameter',
            severity: 'error',
            from: { path: [...PURE_PATHS, PIPELINE_PATH], pathNot: '\\.test\\.ts$' },
            to: { path: '^src/stores/', reachable: true }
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
            comment: 'src/pwa/service-worker.ts and sw-*.ts may only import sw-*.ts and src/constants/pwa.ts',
            severity: 'error',
            from: { path: '^src/pwa/(service-worker|sw-[^/]+)\\.ts$', pathNot: '\\.test\\.ts$' },
            to: { pathNot: '^src/(pwa/sw-[^/]+|constants/pwa)\\.ts$' }
        },
        // ---- end of the general rules: add a new rule block above this line ----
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
        // Known violations (.dependency-cruiser-known-violations.json, ADR-052) only shrink: `npm run
        // lint:deps` fails on a fixed one still listed, and `npm run lint:deps:baseline` only removes
        baseline: {
            mode: 'shrink-only',
            staleEntriesSeverity: 'error'
        },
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
