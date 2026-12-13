import { defineConfig } from 'vitest/config';

export default defineConfig({
    test: {
        include: ['src/**/*.test.ts', 'tools/**/*.test.ts', 'workers/**/*.test.ts', 'scripts/**/*.test.ts'],
        exclude: ['tests/**', 'node_modules/**'],
        coverage: {
            provider: 'v8',
            reporter: ['text', 'json-summary'],
            include: ['src/**/*.ts'],
            exclude: [
                'src/**/*.test.ts',
                'src/test-fixtures.ts',
                'src/**/index.ts',
                'src/types.ts',
                'src/main.ts',
                'src/app/**/*.ts',
                'src/debug.ts',
                'src/constants.ts',
                'src/cart/**/*.ts',
                'src/data-loader/**/*.ts',
                // DOM/Leaflet code is covered by the browser tests; pure modules in these folders stay in
                'src/map/{index,leaflet,outside-gestures,player-layer,shop-map-*,tile-loader,tile-types}.ts',
                'src/search/search-sort.ts',
                // tab-swipe-gesture.ts is pure and stays in
                'src/dialogs/**/!(tab-swipe-gesture).ts',
                'src/history/price-history-view.ts',
                'src/bulk/{bulk-dialog,bulk-amount-view,bulk-plan-view,bulk-sell-view,bulk-chips-view}.ts',
                'src/favorites/**/*.ts',
                'src/navigation/**/*.ts',
                'src/rendering/**/*.ts',
                'src/telemetry/{rum,session}.ts',
                // menu-model.ts is pure and stays in
                'src/quick-search/!(menu-model).ts',
                // Service worker events and registration: covered by tests/pwa.spec.ts
                'src/pwa/{service-worker,register}.ts',
                // Device sync's socket, requests, stores and dialog: covered by features/device-sync.feature;
                // its protocol, entries, engine and client stay in
                'src/sync/{sync-api,sync-connection,sync-dialog,sync-service,sync-stores}.ts',
                // Arranging map art by hand (dialog, page mode, requests, dragging between groups): covered by
                // features/map-art.feature; its model and the grouping stay in
                'src/map-art/{map-art-arrange,map-art-arrange-mode,map-art-arrange-api,map-art-group-edit}.ts',
                'src/test-globals.d.ts'
            ],
            thresholds: {
                statements: 86,
                branches: 79,
                functions: 87,
                lines: 86
            }
        }
    }
});
