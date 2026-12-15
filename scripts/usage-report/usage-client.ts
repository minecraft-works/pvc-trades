/**
 * Reads every dataset of the usage report from the GraphQL Analytics API
 * (ADR-054), one request each. The token needs "Account Analytics: Read".
 * @module scripts/usage-report/usage-client
 */

import type { DatasetResults } from './usage-metrics.js';
import { datasetRequest, type DatasetResult, GRAPHQL_URL, parseDatasetResponse, USAGE_DATASETS, type UsageDatasetKey } from './usage-query.js';

/** Options for {@link fetchUsage} */
export interface UsageClientOptions {
    readonly accountId: string;
    readonly token: string;
    /** UTC day, `YYYY-MM-DD` */
    readonly day: string;
    /** Injected for tests */
    readonly fetch?: typeof fetch;
}

const TIMEOUT_MS = 30_000;

async function fetchDataset(key: UsageDatasetKey, options: UsageClientOptions): Promise<DatasetResult> {
    const send = options.fetch ?? fetch;
    try {
        const response = await send(GRAPHQL_URL, {
            method: 'POST',
            headers: { 'Authorization': `Bearer ${options.token}`, 'Content-Type': 'application/json' },
            body: datasetRequest(USAGE_DATASETS[key], { accountTag: options.accountId, date: options.day }),
            signal: AbortSignal.timeout(TIMEOUT_MS),
        });
        if (!response.ok) { return { ok: false, error: `HTTP ${String(response.status)}` }; }
        return parseDatasetResponse(await response.json());
    } catch (error) {
        return { ok: false, error: error instanceof Error ? error.message : String(error) };
    }
}

/**
 * Read the day's usage, every dataset on its own: one that fails leaves the others
 * @param options - Account, token and day
 * @returns Each dataset's rows or error
 */
export async function fetchUsage(options: UsageClientOptions): Promise<DatasetResults> {
    const read = (key: UsageDatasetKey): Promise<DatasetResult> => fetchDataset(key, options);
    const [workers, durableObjects, durableObjectsPeriodic, durableObjectsStorage, d1, d1Storage, kv, kvStorage] = await Promise.all([
        read('workers'), read('durableObjects'), read('durableObjectsPeriodic'), read('durableObjectsStorage'),
        read('d1'), read('d1Storage'), read('kv'), read('kvStorage'),
    ]);
    return { workers, durableObjects, durableObjectsPeriodic, durableObjectsStorage, d1, d1Storage, kv, kvStorage };
}
