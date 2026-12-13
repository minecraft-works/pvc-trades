import { describe, expect, test } from 'vitest';

import { datasetRequest, parseDatasetResponse, previousUtcDay, USAGE_DATASETS } from './usage-query.js';

describe('previousUtcDay', () => {
    test('is the UTC day before, across a month and a year', () => {
        expect(previousUtcDay(new Date('2026-12-13T00:30:00+01:00'))).toBe('2026-12-11');
        expect(previousUtcDay(new Date('2026-03-01T06:00:00Z'))).toBe('2026-02-28');
        expect(previousUtcDay(new Date('2027-01-01T00:00:00Z'))).toBe('2026-12-31');
    });
});

describe('datasetRequest', () => {
    test('asks one dataset for one day of the account, under the alias rows', () => {
        const body = JSON.parse(datasetRequest(USAGE_DATASETS.d1, { accountTag: 'acc', date: '2026-12-12' })) as { query: string; variables: unknown };
        expect(body.variables).toEqual({ accountTag: 'acc', date: '2026-12-12' });
        expect(body.query).toContain('accounts(filter: { accountTag: $accountTag })');
        expect(body.query).toContain('rows: d1AnalyticsAdaptiveGroups(limit: 10000, filter: { date_geq: $date, date_leq: $date }) '
            + '{ sum { rowsRead rowsWritten } dimensions { databaseId } }');
    });
});

describe('parseDatasetResponse', () => {
    test('returns the rows of the account', () => {
        const rows = [{ sum: { requests: 5 }, dimensions: { scriptName: 'pvc-shops' } }];
        expect(parseDatasetResponse({ data: { viewer: { accounts: [{ rows }] } }, errors: null })).toEqual({ ok: true, rows });
    });

    test('takes null numbers and no rows', () => {
        expect(parseDatasetResponse({ data: { viewer: { accounts: [{ rows: [{ sum: { requests: null } }] }] } } }))
            .toEqual({ ok: true, rows: [{ sum: { requests: null } }] });
        expect(parseDatasetResponse({ data: { viewer: { accounts: [{ rows: null }] } } })).toEqual({ ok: true, rows: [] });
    });

    test('reports the API errors, a missing account and an answer of another shape', () => {
        expect(parseDatasetResponse({ data: null, errors: [{ message: 'unknown field' }, { message: 'not authorized' }] }))
            .toEqual({ ok: false, error: 'unknown field; not authorized' });
        expect(parseDatasetResponse({ data: { viewer: { accounts: [] } } })).toMatchObject({ ok: false, error: expect.stringContaining('account not found') });
        expect(parseDatasetResponse('<html>')).toEqual({ ok: false, error: 'unexpected response' });
    });
});
