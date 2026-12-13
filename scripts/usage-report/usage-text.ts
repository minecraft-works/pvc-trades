/**
 * The usage report's texts (ADR-054): the Markdown summary of a day, written
 * to the workflow's step summary, and the body of the usage issue.
 * @module scripts/usage-report/usage-text
 */

import { ALERT_SHARE, type DatasetFailure, type ScriptRequests, shareOf, type UsageMetric } from './usage-metrics.js';

/** Title of the one open issue the workflow keeps (label `usage`) */
export const ISSUE_TITLE = `Cloudflare usage above ${String(ALERT_SHARE * 100)} % of a Free plan limit`;

/** What a summary shows */
export interface UsageSummary {
    /** UTC day, `YYYY-MM-DD` */
    readonly day: string;
    readonly metrics: readonly UsageMetric[];
    readonly scripts: readonly ScriptRequests[];
    readonly failures: readonly DatasetFailure[];
}

const COUNT = new Intl.NumberFormat('en-US', { maximumFractionDigits: 0 });
const DECIMAL = new Intl.NumberFormat('en-US', { maximumFractionDigits: 1 });
const BYTES_PER_MB = 1e6;
const BYTES_PER_GB = 1e9;
const PERCENT = 100;

/**
 * A metric's value or limit as text
 * @param value - The number
 * @param unit - Its unit
 * @returns e.g. `12,345`, `3.5 GB-s`, `42.1 MB`
 */
export function formatAmount(value: number, unit: UsageMetric['unit']): string {
    if (unit === 'gb-s') { return `${DECIMAL.format(value)} GB-s`; }
    if (unit === 'bytes') {
        return value >= BYTES_PER_GB ? `${DECIMAL.format(value / BYTES_PER_GB)} GB` : `${DECIMAL.format(value / BYTES_PER_MB)} MB`;
    }
    return COUNT.format(value);
}

function limitText(metric: UsageMetric): string {
    if (metric.limit === undefined) { return '–'; }
    return `${formatAmount(metric.limit, metric.unit)}${metric.period === 'day' ? ' a day' : ''}`;
}

function percentText(share: number): string {
    return `${DECIMAL.format(share * PERCENT)} %`;
}

function shareText(metric: UsageMetric): string {
    const share = shareOf(metric);
    if (share === undefined) { return '–'; }
    return share > ALERT_SHARE ? `**${percentText(share)}** ⚠️` : percentText(share);
}

function metricRow(metric: UsageMetric): string {
    const value = metric.value === undefined ? 'not measured' : formatAmount(metric.value, metric.unit);
    return `| ${metric.label} | ${value} | ${limitText(metric)} | ${shareText(metric)} |`;
}

/**
 * The day's report in Markdown
 * @param summary - The day, its metrics, the Workers' requests per script and the datasets that failed
 * @returns The step summary
 */
export function formatSummary(summary: UsageSummary): string {
    const lines = [
        `## Cloudflare Free plan usage on ${summary.day} (UTC)`,
        '',
        '| Metric | Used | Free plan limit | Share |',
        '|---|--:|--:|--:|',
        ...summary.metrics.map(metric => metricRow(metric)),
    ];
    if (summary.scripts.length > 0) {
        lines.push('', '### Workers requests by script', '', '| Script | Requests |', '|---|--:|',
            ...summary.scripts.map(entry => `| ${entry.script} | ${COUNT.format(entry.requests)} |`));
    }
    if (summary.failures.length > 0) {
        lines.push('', '### Not measured', '', ...summary.failures.map(failure => `- \`${failure.dataset}\`: ${failure.error}`));
    }
    return `${lines.join('\n')}\n`;
}

/**
 * The usage issue's text for a day with metrics above {@link ALERT_SHARE}
 * @param summary - The day's report
 * @param over - The metrics above the alert share
 * @param runUrl - The workflow run, for the comment's link
 * @returns Markdown
 */
export function formatIssueBody(summary: UsageSummary, over: readonly UsageMetric[], runUrl: string | undefined): string {
    const lines = [
        `On ${summary.day} (UTC) the account used more than ${String(ALERT_SHARE * PERCENT)} % of these Cloudflare Free plan limits:`,
        '',
        ...over.map(metric => `- **${metric.label}**: ${percentText(shareOf(metric) ?? 0)} `
            + `(${formatAmount(metric.value ?? 0, metric.unit)} of ${limitText(metric)})`),
        '',
        'Past a daily limit Cloudflare refuses requests until 00:00 UTC. What to do: docs/adr/054-usage-monitoring.md.',
    ];
    if (runUrl !== undefined) { lines.push(`Run: ${runUrl}`); }
    lines.push('', '<details><summary>The whole day</summary>', '', formatSummary(summary), '</details>');
    return `${lines.join('\n')}\n`;
}
