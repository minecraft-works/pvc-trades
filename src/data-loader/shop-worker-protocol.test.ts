/**
 * Unit tests for src/data-loader/shop-worker-protocol.ts
 */
import { describe, expect, test } from 'vitest';

import { DEFAULT_CONFIG } from '../app-config.js';
import { createTrade } from '../test-fixtures.js';
import { createResultCollector, isSameSettings, type PipelineResult, type PipelineSettings, toWorkerMessages } from './shop-worker-protocol.js';

const trades = Array.from({ length: 5 }, (_, index) => ({ ...createTrade(1, index + 1, 'Diamond', 10), x: index }));

const RESULT: PipelineResult = {
    kind: 'processed',
    data: {
        trades,
        keys: trades.map(trade => `key ${trade.x}`),
        deviations: trades.map((_, index) => (index === 2 ? undefined : { ratio: 1, percent: 0, text: '0%', isGood: undefined, basis: 'market' })),
        prices: { pairPrices: new Map(), itemValues: new Map(), marketReferences: new Map(), tightRates: new Map(), yardsticks: new Map() },
    },
};

describe('shop worker messages', () => {
    test('carry the trades in parts, then the prices, and join back into the same result', () => {
        const messages = [...toWorkerMessages(7, RESULT, 2)];
        expect(messages.map(message => message.kind)).toEqual(['trades', 'trades', 'trades', 'done']);
        expect(messages.every(message => message.id === 7)).toBe(true);

        const collect = createResultCollector();
        const results = messages.map(message => collect(structuredClone(message)));
        expect(results.slice(0, -1)).toEqual([undefined, undefined, undefined]);
        expect(results.at(-1)).toEqual(RESULT);
    });

    test('are made one at a time, so a sender can post each before the next is made', () => {
        const messages = toWorkerMessages(7, RESULT, 2);
        expect(messages.next().value).toMatchObject({ kind: 'trades', trades: trades.slice(0, 2) });
        expect(messages.next().value).toMatchObject({ kind: 'trades', trades: trades.slice(2, 4) });
        expect([...messages].map(message => message.kind)).toEqual(['trades', 'done']);
    });

    test('carry no trades when there are none', () => {
        const empty: PipelineResult = { kind: 'processed', data: { trades: [], keys: [], deviations: [], prices: { pairPrices: new Map(), itemValues: new Map(), marketReferences: new Map(), tightRates: new Map(), yardsticks: new Map() } } };
        const messages = [...toWorkerMessages(1, empty, 1000)];
        expect(messages.map(message => message.kind)).toEqual(['done']);
        expect(createResultCollector()(messages[0] ?? { id: 1, kind: 'invalid' })).toEqual(empty);
    });

    test('report shop data that failed validation in one message', () => {
        const messages = [...toWorkerMessages(3, { kind: 'invalid' }, 1000)];
        expect(messages).toEqual([{ id: 3, kind: 'invalid' }]);
        expect(createResultCollector()({ id: 3, kind: 'invalid' })).toEqual({ kind: 'invalid' });
    });
});

describe('pipeline settings', () => {
    const settings: PipelineSettings = { config: DEFAULT_CONFIG, coreBlocks: ['diamond'], blockConversions: {}, rules: [] };

    test('are the same while the stores and rules keep their values', () => {
        expect(isSameSettings(settings, { ...settings })).toBe(true);
    });

    test.each([
        ['config', { config: { ...DEFAULT_CONFIG } }],
        ['core blocks', { coreBlocks: ['diamond'] }],
        ['block conversions', { blockConversions: {} }],
        ['rules', { rules: [] }],
    ])('differ when the %s are replaced', (_name, change) => {
        expect(isSameSettings(settings, { ...settings, ...change })).toBe(false);
    });
});
