import { describe, expect, test } from 'vitest';

import { DEFAULT_CONFIG } from '../../src/app-config.js';
import { processTrade } from '../../src/library.js';
import type { Trade } from '../../src/types.js';
import type { ValuationSettings } from '../../src/valuation/valuation-settings.js';
import { createD1Stub } from '../../tests/helpers/d1-stub.js';
import type { D1Client } from './d1-client.js';
import { collectLiveReasonablePrices, parseSmoothedPriceState, readMarketPriceState, recordMarketPrices, toMarketPriceMap } from './market-prices.js';

const SETTINGS: ValuationSettings = {
    config: DEFAULT_CONFIG,
    coreBlocks: ['Diamond Block', 'Diamond', 'Emerald'],
    blockConversions: { 'diamond block': { base: 'Diamond', multiplier: 9 } },
};

function makeTrade(owner: string, price: number, stock: number, x: number): Trade {
    return processTrade(
        {
            resultItem: { type: 'DIAMOND', name: '', amount: 1 },
            item1: { type: 'EMERALD', name: '', amount: price },
            stock,
        },
        { shopOwner: owner, location: `${String(x)}.0, 64.0, 0.0`, world: 'World', recipes: [] },
        []
    );
}

function stubClient(): { client: D1Client; database: ReturnType<typeof createD1Stub> } {
    const database = createD1Stub(new URL('../../workers/history/migrations', import.meta.url));
    const client: D1Client = {
        query: async (sql, parameters = []) => {
            const statement = database.prepare(sql);
            const { results } = await (parameters.length > 0 ? statement.bind(...parameters) : statement).all();
            return results;
        },
        batch: async (statements) => {
            for (const item of statements) {
                const statement = database.prepare(item.sql);
                await (item.parameters && item.parameters.length > 0 ? statement.bind(...item.parameters) : statement).all();
            }
        },
    };
    return { client, database };
}

describe('scripts/history/market-prices', () => {
    test('collects stock-weighted reasonable prices from tradable offers', () => {
        const trades = [
            makeTrade('A', 16, 40, 0),
            makeTrade('B', 22, 80, 100),
            makeTrade('C', 32, 10, 200),
            makeTrade('SoldOut', 1, 0, 300),
        ];
        const live = collectLiveReasonablePrices(trades, SETTINGS);
        const price = live.get('diamond|emerald');
        expect(price).toBeGreaterThanOrEqual(16);
        expect(price).toBeLessThanOrEqual(18);
    });

    test('records and reads back EMA state across hourly snapshots', async () => {
        const { client } = stubClient();
        const ts1 = 1_800_000_000;
        const first = await recordMarketPrices(client, [makeTrade('A', 16, 40, 0), makeTrade('B', 16, 40, 100)], SETTINGS, ts1);
        expect(toMarketPriceMap(first).get('diamond|emerald')).toBe(16);

        const loaded = await readMarketPriceState(client);
        expect(loaded).toEqual(first);

        // An hour later, prices spike to 22: EMA barely moves
        const second = await recordMarketPrices(client, [makeTrade('A', 22, 40, 0), makeTrade('B', 22, 40, 100)], SETTINGS, ts1 + 3600, loaded);
        const smoothed = toMarketPriceMap(second).get('diamond|emerald');
        expect(smoothed).toBeGreaterThan(16);
        expect(smoothed).toBeLessThan(16.05);
    });

    test('parses malformed state gracefully as empty', () => {
        expect(parseSmoothedPriceState(undefined)).toEqual({ at: 0, entries: {} });
        expect(parseSmoothedPriceState('not json')).toEqual({ at: 0, entries: {} });
    });
});
