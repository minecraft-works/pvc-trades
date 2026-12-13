import { describe, expect, test } from 'vitest';

import type { UsageMetric } from './usage-metrics.js';
import { formatAmount, formatIssueBody, formatSummary, type UsageSummary } from './usage-text.js';

const WORKERS: UsageMetric = { label: 'Workers requests', unit: 'count', value: 72_345, limit: 100_000, period: 'day' };
const STORAGE: UsageMetric = { label: 'D1 storage', unit: 'bytes', value: 42_100_000, limit: 5e9, period: 'total' };
const MESSAGES: UsageMetric = { label: 'Durable Objects incoming WebSocket messages', unit: 'count', value: undefined, period: 'day' };

const SUMMARY: UsageSummary = {
    day: '2026-12-12',
    metrics: [WORKERS, STORAGE, MESSAGES],
    scripts: [{ script: 'pvc-shops', requests: 70_000 }],
    failures: [{ dataset: 'durableObjectsPeriodicGroups', error: 'not authorized' }],
};

describe('formatAmount', () => {
    test('writes counts, GB-s and bytes', () => {
        expect(formatAmount(1_234_567, 'count')).toBe('1,234,567');
        expect(formatAmount(12.34, 'gb-s')).toBe('12.3 GB-s');
        expect(formatAmount(42_100_000, 'bytes')).toBe('42.1 MB');
        expect(formatAmount(5e9, 'bytes')).toBe('5 GB');
    });
});

describe('formatSummary', () => {
    test('shows each metric against its limit, marks those above 60 %, then the scripts and what failed', () => {
        expect(formatSummary(SUMMARY)).toBe([
            '## Cloudflare Free plan usage on 2026-12-12 (UTC)',
            '',
            '| Metric | Used | Free plan limit | Share |',
            '|---|--:|--:|--:|',
            '| Workers requests | 72,345 | 100,000 a day | **72.3 %** ⚠️ |',
            '| D1 storage | 42.1 MB | 5 GB | 0.8 % |',
            '| Durable Objects incoming WebSocket messages | not measured | – | – |',
            '',
            '### Workers requests by script',
            '',
            '| Script | Requests |',
            '|---|--:|',
            '| pvc-shops | 70,000 |',
            '',
            '### Not measured',
            '',
            '- `durableObjectsPeriodicGroups`: not authorized',
            '',
        ].join('\n'));
    });
});

describe('formatIssueBody', () => {
    test('lists the metrics above 60 %, links the run and keeps the whole day', () => {
        const body = formatIssueBody(SUMMARY, [WORKERS], 'https://github.com/o/r/actions/runs/1');
        expect(body).toContain('- **Workers requests**: 72.3 % (72,345 of 100,000 a day)');
        expect(body).toContain('Run: https://github.com/o/r/actions/runs/1');
        expect(body).toContain(formatSummary(SUMMARY));
        expect(formatIssueBody(SUMMARY, [WORKERS], undefined)).not.toContain('Run:');
    });
});
