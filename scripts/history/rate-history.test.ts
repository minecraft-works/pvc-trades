import { describe, expect, test } from 'vitest';

import type { CurrencyGraph } from '../../src/valuation/currency-graph.js';
import { createD1Stub } from '../../tests/helpers/d1-stub.js';
import type { D1Client } from './d1-client.js';
import { collectCurrencyRates, diffCurrencyRates, recordCurrencyRates } from './rate-history.js';

function stubGraph(rates: Readonly<Record<string, { buy?: number; sell?: number }>>, currencies: readonly string[]): CurrencyGraph {
    return {
        currencies,
        quote: (from, to) => {
            const entry = rates[`${from}|${to}`];
            return entry ? {
                mid: entry.buy !== undefined && entry.sell !== undefined ? Math.sqrt(entry.buy * entry.sell) : (entry.buy ?? entry.sell ?? 1),
                buy: entry.buy,
                sell: entry.sell,
                via: [],
                crossed: false,
            } : undefined;
        },
    };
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

describe('scripts/history/rate-history', () => {
    test('collects every connected currency pair in lowercase', () => {
        const graph = stubGraph(
            { 'Diamond|Emerald': { buy: 180, sell: 144 }, 'Emerald|Diamond': { buy: 1 / 144, sell: 1 / 180 } },
            ['Diamond', 'Emerald']
        );
        expect(collectCurrencyRates(graph)).toEqual([
            { from: 'diamond', to: 'emerald', buy: 180, sell: 144 },
            { from: 'emerald', to: 'diamond', buy: Number((1 / 144).toPrecision(6)), sell: Number((1 / 180).toPrecision(6)) },
        ]);
    });

    test('diffs new, moved (>0.5%), unchanged, and vanished pairs', () => {
        const previous = new Map([
            ['diamond|emerald', { from: 'diamond', to: 'emerald', buy: 180, sell: 144 }],
            ['gold|emerald', { from: 'gold', to: 'emerald', buy: 10, sell: 8 }],
        ]);
        const changed = diffCurrencyRates(previous, [
            { from: 'diamond', to: 'emerald', buy: 180.5, sell: 144 }, // < 0.5%: skipped
            { from: 'netherite', to: 'diamond', buy: 135, sell: 108 }, // new
        ]);
        expect(changed).toEqual([
            { from: 'netherite', to: 'diamond', buy: 135, sell: 108 },
            { from: 'gold', to: 'emerald', buy: undefined, sell: undefined },
        ]);
    });

    test('records only changed rows across hourly snapshots', async () => {
        const { client } = stubClient();
        const ts = 1_800_000_000;
        const graph1 = stubGraph({ 'Diamond|Emerald': { buy: 180, sell: 144 } }, ['Diamond', 'Emerald']);
        expect(await recordCurrencyRates(client, graph1, ts)).toBe(1);
        expect(await recordCurrencyRates(client, graph1, ts + 3600)).toBe(0);

        const graph2 = stubGraph({ 'Diamond|Emerald': { buy: 200, sell: 144 } }, ['Diamond', 'Emerald']);
        expect(await recordCurrencyRates(client, graph2, ts + 7200)).toBe(1);
    });
});
