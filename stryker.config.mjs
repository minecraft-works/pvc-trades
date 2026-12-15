/** @type {import('@stryker-mutator/api/core').PartialStrykerOptions} */
export default {
    packageManager: 'npm',
    reporters: ['html', 'clear-text', 'progress'],
    htmlReporter: {
        fileName: 'reports/mutation/index.html'
    },
    testRunner: 'vitest',
    checkers: ['typescript'],
    tsconfigFile: 'tsconfig.json',
    vitest: {
        configFile: 'vitest.config.js'
    },
    mutate: [
        'src/library.ts',
        'src/trade-cost.ts',
        'src/tile-coords.ts',
        'src/trade-key.ts',
        'src/valuation/*.ts',
        'src/bulk/{bulk-item,bulk-lots,bulk-piles,bulk-plan,bulk-rates,bulk-sell,bulk-sell-summary,bulk-summary,bulk-variants,cheaper-cart}.ts',
        'src/routing/*.ts',
        'src/interpolation/interpolation.ts',
        'src/polling/visibility-poller.ts',
        'src/map/dot-groups.ts',
        'src/map/gesture-math.ts',
        'src/map/player-labels.ts',
        'src/map/tile-pyramid.ts',
        'src/search/deviation.ts',
        'src/search/query.ts',
        'src/search/shop-filter.ts',
        'src/search/sort-results.ts',
        'src/search/text-match.ts',
        'src/search/trade-filter.ts',
        'src/stores/cart-store.ts',
        'src/stores/navigation-store.ts',
        'src/stores/route-progress-store.ts',
        'src/stores/favorites-store.ts',
        'src/stores/player-interpolator.ts',
        'src/pwa/sw-*.ts',
        'src/data-loader/data-source.ts',
        '!src/**/*.test.ts'
    ],
    // Mutation score thresholds
    thresholds: {
        high: 85,
        low: 70,
        break: 65
    },
    // Performance settings
    concurrency: 4,
    timeoutMS: 10000,
    // Incremental mode for faster re-runs
    incremental: true,
    incrementalFile: '.stryker-tmp/incremental.json'
};
