/**
 * The usage report's numbers (ADR-054): one UTC day's usage from the
 * GraphQL datasets, each next to its Cloudflare Workers Free plan limit.
 * @module scripts/usage-report/usage-metrics
 */

import { type DatasetResult, USAGE_DATASETS, type UsageDatasetKey, type UsageRow } from './usage-query.js';

/** A share of a limit above this opens (or updates) the usage issue */
export const ALERT_SHARE = 0.6;

const GB = 1e9;
const MB = 1e6;

/** How a metric's value reads */
export type MetricUnit = 'count' | 'gb-s' | 'bytes';

/** One measured value and its Free plan limit */
export interface UsageMetric {
    readonly label: string;
    readonly unit: MetricUnit;
    /** Undefined when its dataset could not be read */
    readonly value: number | undefined;
    /** Undefined when the Free plan has none (shown for context) */
    readonly limit?: number;
    /** `day` for a daily limit, `total` for storage */
    readonly period: 'day' | 'total';
}

/** The results of every dataset */
export type DatasetResults = Readonly<Record<UsageDatasetKey, DatasetResult>>;

/** One script's Worker requests */
export interface ScriptRequests {
    readonly script: string;
    readonly requests: number;
}

/** A dataset the report could not read, and why */
export interface DatasetFailure {
    readonly dataset: string;
    readonly error: string;
}

/**
 * The datasets that could not be read
 * @param results - The datasets' results
 * @returns The GraphQL name of each, with its error
 */
export function failuresOf(results: DatasetResults): DatasetFailure[] {
    const names = new Map<string, string>(Object.entries(USAGE_DATASETS).map(([key, dataset]) => [key, dataset.name]));
    return Object.entries(results).flatMap(([key, result]) => (result.ok ? [] : [{ dataset: names.get(key) ?? key, error: result.error }]));
}

function rowsOf(result: DatasetResult): readonly UsageRow[] | undefined {
    return result.ok ? result.rows : undefined;
}

function sumOf(rows: readonly UsageRow[] | undefined, field: string, part: 'sum' | 'max' = 'sum'): number | undefined {
    return rows?.reduce((total, row) => total + (row[part]?.[field] ?? 0), 0);
}

function largestOf(rows: readonly UsageRow[] | undefined, field: string): number | undefined {
    return rows && Math.max(0, ...rows.map(row => row.max?.[field] ?? 0));
}

function kvRequests(rows: readonly UsageRow[] | undefined, actionType: string): number | undefined {
    return sumOf(rows?.filter(row => row.dimensions?.['actionType'] === actionType), 'requests');
}

/**
 * The day's usage against the Free plan's limits (Workers, Durable Objects, D1, KV pricing
 * and limits pages). Durable Object requests are counted as measured: an incoming WebSocket
 * message counts as one (billing counts 20 as one; whether the Free plan's daily limit does is
 * not stated), so the share can only overstate
 * @param results - The datasets' results
 * @returns The metrics, in report order
 */
export function measureUsage(results: DatasetResults): UsageMetric[] {
    const periodic = rowsOf(results.durableObjectsPeriodic);
    const d1 = rowsOf(results.d1);
    const d1Storage = rowsOf(results.d1Storage);
    const kv = rowsOf(results.kv);
    return [
        { label: 'Workers requests', unit: 'count', value: sumOf(rowsOf(results.workers), 'requests'), limit: 100_000, period: 'day' },
        { label: 'Durable Objects requests', unit: 'count', value: sumOf(rowsOf(results.durableObjects), 'requests'), limit: 100_000, period: 'day' },
        { label: 'Durable Objects incoming WebSocket messages', unit: 'count', value: sumOf(periodic, 'inboundWebsocketMsgCount'), period: 'day' },
        { label: 'Durable Objects duration', unit: 'gb-s', value: sumOf(periodic, 'duration'), limit: 13_000, period: 'day' },
        { label: 'Durable Objects rows read', unit: 'count', value: sumOf(periodic, 'rowsRead'), limit: 5_000_000, period: 'day' },
        { label: 'Durable Objects rows written', unit: 'count', value: sumOf(periodic, 'rowsWritten'), limit: 100_000, period: 'day' },
        { label: 'Durable Objects storage', unit: 'bytes', value: sumOf(rowsOf(results.durableObjectsStorage), 'storedBytes', 'max'), limit: 5 * GB, period: 'total' },
        { label: 'D1 rows read', unit: 'count', value: sumOf(d1, 'rowsRead'), limit: 5_000_000, period: 'day' },
        { label: 'D1 rows written', unit: 'count', value: sumOf(d1, 'rowsWritten'), limit: 100_000, period: 'day' },
        { label: 'D1 storage', unit: 'bytes', value: sumOf(d1Storage, 'databaseSizeBytes', 'max'), limit: 5 * GB, period: 'total' },
        { label: 'D1 largest database', unit: 'bytes', value: largestOf(d1Storage, 'databaseSizeBytes'), limit: 500 * MB, period: 'total' },
        { label: 'KV reads', unit: 'count', value: kvRequests(kv, 'read'), limit: 100_000, period: 'day' },
        { label: 'KV writes', unit: 'count', value: kvRequests(kv, 'write'), limit: 1000, period: 'day' },
        { label: 'KV deletes', unit: 'count', value: kvRequests(kv, 'delete'), limit: 1000, period: 'day' },
        { label: 'KV lists', unit: 'count', value: kvRequests(kv, 'list'), limit: 1000, period: 'day' },
        { label: 'KV storage', unit: 'bytes', value: sumOf(rowsOf(results.kvStorage), 'byteCount', 'max'), limit: 1 * GB, period: 'total' },
    ];
}

/**
 * The share of its limit a metric uses
 * @param metric - The metric
 * @returns 0.25 for a quarter; undefined without a value or a limit
 */
export function shareOf(metric: UsageMetric): number | undefined {
    return metric.value === undefined || metric.limit === undefined ? undefined : metric.value / metric.limit;
}

/**
 * The metrics above {@link ALERT_SHARE} of their limit
 * @param metrics - The day's metrics
 * @returns Those to raise in the usage issue
 */
export function metricsOverAlert(metrics: readonly UsageMetric[]): UsageMetric[] {
    return metrics.filter(metric => (shareOf(metric) ?? 0) > ALERT_SHARE);
}

/**
 * The day's Worker requests per script, most first
 * @param result - The Workers dataset's result
 * @returns One entry per script; none when the dataset could not be read
 */
export function requestsByScript(result: DatasetResult): ScriptRequests[] {
    const totals = new Map<string, number>();
    for (const row of rowsOf(result) ?? []) {
        const script = String(row.dimensions?.['scriptName'] ?? '(unknown)');
        totals.set(script, (totals.get(script) ?? 0) + (row.sum?.['requests'] ?? 0));
    }
    return [...totals].map(([script, requests]) => ({ script, requests }))
        .toSorted((a, b) => b.requests - a.requests || a.script.localeCompare(b.script));
}
