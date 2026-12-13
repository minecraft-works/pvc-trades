/**
 * The path rules of .dependency-cruiser.cjs (ADR-052), checked on example imports: a regex typo
 * (such as the run of spaces that once disabled part of library-no-dom) fails here.
 */
import { createRequire } from 'node:module';

import { describe, expect, test } from 'vitest';

interface PathRestriction {
    readonly path?: string | readonly string[];
    readonly pathNot?: string | readonly string[];
}

interface Rule {
    readonly name: string;
    readonly from: PathRestriction;
    readonly to: PathRestriction;
}

const require = createRequire(import.meta.url);
const { forbidden } = require('../.dependency-cruiser.cjs') as { forbidden: readonly Rule[] };

function matches(restriction: PathRestriction, file: string): boolean {
    const any = (patterns: string | readonly string[]): boolean => [patterns].flat().some((pattern) => new RegExp(pattern).test(file));
    return (restriction.path === undefined || any(restriction.path))
        && (restriction.pathNot === undefined || !any(restriction.pathNot));
}

function forbids(ruleName: string, from: string, to: string): boolean {
    const rule = forbidden.find((candidate) => candidate.name === ruleName);
    if (rule === undefined) { throw new Error(`No rule ${ruleName}`); }
    return matches(rule.from, from) && matches(rule.to, to);
}

describe('dependency rules', () => {
    test.each([
        ['library-no-dom', 'src/library.ts', 'src/navigation/nav-state.ts'],
        ['library-no-dom', 'src/library.ts', 'src/main.ts'],
        ['pure-no-ui', 'src/bulk/bulk-plan.ts', 'src/rendering/render.ts'],
        ['pure-no-ui', 'src/search/query.ts', 'src/dialogs/dialog-utilities.ts'],
        ['pure-no-ui', 'src/sync/sync-engine.ts', 'src/sync/sync-connection.ts'],
        ['pure-no-ui', 'src/valuation/flips.ts', 'src/map-art/map-art-page.ts'],
        ['workers-scripts-no-ui', 'workers/sync/index.ts', 'src/sync/sync-dialog.ts'],
        ['workers-scripts-no-ui', 'scripts/history-snapshot.ts', 'src/app/app.ts'],
        ['workers-scripts-no-ui', 'scripts/history/map-signatures.ts', 'src/map-art/map-art-page.ts'],
        ['workers-no-stores', 'workers/history/index.ts', 'src/stores/config-store.ts'],
        ['scripts-no-stores', 'scripts/history-snapshot.ts', 'src/stores/config-store.ts'],
        ['pure-no-stores', 'src/valuation/statistics.ts', 'src/stores/config-store.ts'],
        ['pure-no-stores', 'src/data-loader/shop-pipeline.ts', 'src/stores/block-conversions-store.ts'],
        ['map-art-ui-private', 'src/dialogs/trade-details.ts', 'src/map-art/map-art-view.ts'],
        ['map-art-entry-map-art-rows', 'src/app/trade-rows.ts', 'src/map-art/map-art-rows.ts'],
        ['map-art-entry-map-art-marks', 'src/app/cart-setup.ts', 'src/map-art/map-art-marks.ts'],
        ['bulk-ui-private', 'src/app/bulk-trade-dialog.ts', 'src/bulk/bulk-plan-view.ts'],
        ['bulk-entry-bulk-dialog', 'src/app/cart-lazy.ts', 'src/bulk/bulk-dialog.ts'],
        ['sync-ui-private', 'src/app/sync-lazy.ts', 'src/sync/sync-connection.ts'],
        ['sync-entry-sync-service', 'src/app/sync-setup.ts', 'src/sync/sync-service.ts']
    ])('%s forbids %s → %s', (rule, from, to) => {
        expect(forbids(rule, from, to)).toBe(true);
    });

    test.each([
        ['library-no-dom', 'src/library.ts', 'src/map/worlds.ts'],
        ['library-no-dom', 'src/library.ts', 'src/valuation/item-identity.ts'],
        ['pure-no-ui', 'src/search/search-sort.ts', 'src/rendering/render.ts'],
        ['pure-no-ui', 'src/valuation/flips.ts', 'src/map/worlds.ts'],
        ['pure-no-ui', 'src/bulk/cheaper-cart.ts', 'src/cart/shopping-list.ts'],
        ['workers-scripts-no-ui', 'workers/sync/index.ts', 'src/contracts/sync-messages.ts'],
        ['workers-scripts-no-ui', 'scripts/history/map-signatures.ts', 'src/contracts/map-colors.ts'],
        ['workers-scripts-no-ui', 'scripts/price-index.ts', 'src/search/deviation.ts'],
        ['scripts-no-stores', 'scripts/history/snapshot-job.test.ts', 'src/stores/index.ts'],
        ['pure-no-stores', 'src/data-loader/data-loader.ts', 'src/stores/config-store.ts'],
        ['map-art-ui-private', 'src/map-art/map-art-page.ts', 'src/map-art/map-art-view.ts'],
        ['map-art-ui-private', 'src/app/history-lazy.ts', 'src/map-art/map-art-rows.ts'],
        ['map-art-ui-private', 'src/dialogs/trade-details.ts', 'src/map-art/map-art-index.ts'],
        ['map-art-entry-map-art-rows', 'src/app/history-lazy.ts', 'src/map-art/map-art-rows.ts'],
        ['map-art-entry-map-art-marks', 'src/rendering/trade-renderer.ts', 'src/map-art/map-art-marks.ts'],
        ['bulk-entry-bulk-dialog', 'src/app/bulk-trade-dialog.ts', 'src/bulk/bulk-dialog.ts'],
        ['bulk-ui-private', 'src/cart/cheaper-cart-notice.ts', 'src/bulk/cheaper-cart.ts'],
        ['sync-entry-sync-service', 'src/app/sync-lazy.ts', 'src/sync/sync-service.ts'],
        ['sync-ui-private', 'src/map-art/map-art-arrange-api.ts', 'src/contracts/map-art-reports.ts']
    ])('%s allows %s → %s', (rule, from, to) => {
        expect(forbids(rule, from, to)).toBe(false);
    });
});
