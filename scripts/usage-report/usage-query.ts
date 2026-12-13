/**
 * The GraphQL Analytics API queries of the usage report (ADR-054): one query
 * per dataset, so a dataset the token can't read (or that Cloudflare renamed)
 * costs only its own lines of the report. Every dataset is filtered to one
 * UTC day, the period of the Free plan's daily limits.
 * @module scripts/usage-report/usage-query
 */

import * as v from 'valibot';

/** The GraphQL endpoint of the Cloudflare API */
export const GRAPHQL_URL = 'https://api.cloudflare.com/client/v4/graphql';

/** A dataset of the GraphQL Analytics API and the fields the report reads */
export interface UsageDataset {
    /** The dataset's field under `viewer.accounts` */
    readonly name: string;
    /** The selection: `sum`, `max` and the `dimensions` to group by */
    readonly fields: string;
}

/**
 * The datasets the report reads. Field names as in Cloudflare's docs (Workers, Durable
 * Objects, D1 and KV "Metrics and analytics" pages): Durable Object `duration` is in GB-s,
 * and the incoming messages of hibernated WebSockets count as requests
 */
export const USAGE_DATASETS = {
    workers: { name: 'workersInvocationsAdaptive', fields: 'sum { requests } dimensions { scriptName }' },
    durableObjects: { name: 'durableObjectsInvocationsAdaptiveGroups', fields: 'sum { requests }' },
    durableObjectsPeriodic: { name: 'durableObjectsPeriodicGroups', fields: 'sum { duration rowsRead rowsWritten inboundWebsocketMsgCount }' },
    durableObjectsStorage: { name: 'durableObjectsStorageGroups', fields: 'max { storedBytes }' },
    d1: { name: 'd1AnalyticsAdaptiveGroups', fields: 'sum { rowsRead rowsWritten } dimensions { databaseId }' },
    d1Storage: { name: 'd1StorageAdaptiveGroups', fields: 'max { databaseSizeBytes } dimensions { databaseId }' },
    kv: { name: 'kvOperationsAdaptiveGroups', fields: 'sum { requests } dimensions { actionType }' },
    kvStorage: { name: 'kvStorageAdaptiveGroups', fields: 'max { byteCount } dimensions { namespaceId }' },
} as const satisfies Record<string, UsageDataset>;

/** The key of a dataset in {@link USAGE_DATASETS} */
export type UsageDatasetKey = keyof typeof USAGE_DATASETS;

const ROW_LIMIT = 10_000;

/**
 * The UTC day before a moment
 * @param now - The moment
 * @returns `YYYY-MM-DD`
 */
export function previousUtcDay(now: Date): string {
    const day = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate() - 1));
    return day.toISOString().slice(0, 10);
}

/**
 * The GraphQL request for one dataset and day
 * @param dataset - The dataset
 * @param variables - The account and the day
 * @param variables.accountTag - Cloudflare account id
 * @param variables.date - UTC day, `YYYY-MM-DD`
 * @returns The request body (`query`, `variables`) as JSON
 */
export function datasetRequest(dataset: UsageDataset, variables: { readonly accountTag: string; readonly date: string }): string {
    const query = 'query Usage($accountTag: string!, $date: Date!) { viewer { accounts(filter: { accountTag: $accountTag }) { '
        + `rows: ${dataset.name}(limit: ${String(ROW_LIMIT)}, filter: { date_geq: $date, date_leq: $date }) { ${dataset.fields} } } } }`;
    return JSON.stringify({ query, variables });
}

const NumbersSchema = v.record(v.string(), v.nullish(v.number()));

const RowSchema = v.looseObject({
    sum: v.optional(NumbersSchema),
    max: v.optional(NumbersSchema),
    dimensions: v.optional(v.record(v.string(), v.nullish(v.union([v.string(), v.number()])))),
});

/** One group of a dataset: its sums, maxima and dimensions */
export type UsageRow = v.InferOutput<typeof RowSchema>;

const ResponseSchema = v.looseObject({
    data: v.nullish(v.looseObject({
        viewer: v.nullish(v.looseObject({
            accounts: v.array(v.looseObject({ rows: v.nullish(v.array(RowSchema)) })),
        })),
    })),
    errors: v.nullish(v.array(v.looseObject({ message: v.string() }))),
});

/** A dataset's rows, or why there are none */
export type DatasetResult = { readonly ok: true; readonly rows: readonly UsageRow[] } | { readonly ok: false; readonly error: string };

/**
 * Read the GraphQL API's answer for one dataset
 * @param body - The parsed JSON body
 * @returns Its rows, or the API's error
 */
export function parseDatasetResponse(body: unknown): DatasetResult {
    const parsed = v.safeParse(ResponseSchema, body);
    if (!parsed.success) { return { ok: false, error: 'unexpected response' }; }
    const { data, errors } = parsed.output;
    if (errors && errors.length > 0) { return { ok: false, error: errors.map(error => error.message).join('; ') }; }
    const account = data?.viewer?.accounts[0];
    if (!account) { return { ok: false, error: 'account not found (check CLOUDFLARE_ACCOUNT_ID and the token)' }; }
    return { ok: true, rows: account.rows ?? [] };
}
