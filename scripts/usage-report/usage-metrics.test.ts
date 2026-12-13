import { describe, expect, test } from 'vitest';

import { type DatasetResults, failuresOf, measureUsage, metricsOverAlert, requestsByScript, shareOf, type UsageMetric } from './usage-metrics.js';
import type { DatasetResult, UsageRow } from './usage-query.js';

function ok(...rows: UsageRow[]): DatasetResult {
    return { ok: true, rows };
}

const EMPTY: DatasetResults = {
    workers: ok(), durableObjects: ok(), durableObjectsPeriodic: ok(), durableObjectsStorage: ok(),
    d1: ok(), d1Storage: ok(), kv: ok(), kvStorage: ok(),
};

function metric(metrics: readonly UsageMetric[], label: string): UsageMetric | undefined {
    return metrics.find(entry => entry.label === label);
}

describe('measureUsage', () => {
    test('adds up the groups of each dataset', () => {
        const metrics = measureUsage({
            ...EMPTY,
            workers: ok({ sum: { requests: 40_000 }, dimensions: { scriptName: 'pvc-shops' } }, { sum: { requests: 2000 }, dimensions: { scriptName: 'pvc-sync' } }),
            durableObjectsPeriodic: ok({ sum: { duration: 120.5, rowsRead: 10, rowsWritten: 4, inboundWebsocketMsgCount: 900 } }),
            d1: ok({ sum: { rowsRead: 3_000_000, rowsWritten: 50 }, dimensions: { databaseId: 'a' } }, { sum: { rowsRead: 1, rowsWritten: null } }),
            d1Storage: ok({ max: { databaseSizeBytes: 300e6 }, dimensions: { databaseId: 'a' } }, { max: { databaseSizeBytes: 100e6 }, dimensions: { databaseId: 'b' } }),
            kv: ok({ sum: { requests: 700 }, dimensions: { actionType: 'read' } }, { sum: { requests: 288 }, dimensions: { actionType: 'write' } }),
        });

        expect(metric(metrics, 'Workers requests')?.value).toBe(42_000);
        expect(metric(metrics, 'Durable Objects duration')?.value).toBe(120.5);
        expect(metric(metrics, 'Durable Objects incoming WebSocket messages')?.value).toBe(900);
        expect(metric(metrics, 'D1 rows read')?.value).toBe(3_000_001);
        expect(metric(metrics, 'D1 rows written')?.value).toBe(50);
        expect(metric(metrics, 'D1 storage')?.value).toBe(400e6);
        expect(metric(metrics, 'D1 largest database')?.value).toBe(300e6);
        expect(metric(metrics, 'KV reads')?.value).toBe(700);
        expect(metric(metrics, 'KV writes')?.value).toBe(288);
        expect(metric(metrics, 'KV lists')?.value).toBe(0);
    });

    test('leaves the metrics of a dataset that failed without a value', () => {
        const metrics = measureUsage({ ...EMPTY, kv: { ok: false, error: 'not authorized' } });
        expect(metric(metrics, 'KV reads')?.value).toBeUndefined();
        expect(metric(metrics, 'KV storage')?.value).toBe(0);
    });
});

describe('shares of the Free plan', () => {
    test('a share is the value over its limit; above 60 % raises the issue', () => {
        const metrics = measureUsage({
            ...EMPTY,
            workers: ok({ sum: { requests: 60_000 } }),
            durableObjects: ok({ sum: { requests: 60_001 } }),
            d1Storage: ok({ max: { databaseSizeBytes: 450e6 } }),
        });

        expect(shareOf(metric(metrics, 'Workers requests') ?? { label: '', unit: 'count', value: 0, period: 'day' })).toBe(0.6);
        expect(metricsOverAlert(metrics).map(entry => entry.label)).toEqual(['Durable Objects requests', 'D1 largest database']);
    });

    test('a metric without a value or a limit has no share', () => {
        expect(shareOf({ label: 'x', unit: 'count', value: undefined, limit: 10, period: 'day' })).toBeUndefined();
        expect(shareOf({ label: 'x', unit: 'count', value: 5, period: 'day' })).toBeUndefined();
    });
});

describe('requestsByScript', () => {
    test('totals each script, most first', () => {
        const result = ok(
            { sum: { requests: 5 }, dimensions: { scriptName: 'pvc-sync' } },
            { sum: { requests: 70 }, dimensions: { scriptName: 'pvc-shops' } },
            { sum: { requests: 10 }, dimensions: { scriptName: 'pvc-sync' } },
        );
        expect(requestsByScript(result)).toEqual([{ script: 'pvc-shops', requests: 70 }, { script: 'pvc-sync', requests: 15 }]);
        expect(requestsByScript({ ok: false, error: 'x' })).toEqual([]);
    });
});

describe('failuresOf', () => {
    test('names the GraphQL dataset of each failure', () => {
        expect(failuresOf({ ...EMPTY, durableObjectsStorage: { ok: false, error: 'unknown field' } }))
            .toEqual([{ dataset: 'durableObjectsStorageGroups', error: 'unknown field' }]);
    });
});
