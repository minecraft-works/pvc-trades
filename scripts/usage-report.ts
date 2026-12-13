/**
 * Cloudflare Free plan usage report (ADR-054), run daily by
 * .github/workflows/usage-report.yml: reads one UTC day (yesterday by default)
 * of Workers, Durable Objects, D1 and KV usage from the GraphQL Analytics
 * API and shows it against the Free plan's limits. Writes the Markdown to the
 * step summary when run in GitHub Actions; above 60 % of a limit, writes the
 * usage issue's body to `--issue-file` and its title to the step's outputs.
 *
 * Usage: `CLOUDFLARE_ACCOUNT_ID=… CF_ANALYTICS_TOKEN=… npm run usage:report [-- YYYY-MM-DD] [--issue-file <path>]`
 * The token needs the permission "Account Analytics: Read" (the one of `telemetry:report`).
 */
import { appendFileSync, writeFileSync } from 'node:fs';
import { parseArgs } from 'node:util';

import { fetchUsage } from './usage-report/usage-client';
import { failuresOf, measureUsage, metricsOverAlert, requestsByScript } from './usage-report/usage-metrics';
import { previousUtcDay } from './usage-report/usage-query';
import { formatIssueBody, formatSummary, ISSUE_TITLE, type UsageSummary } from './usage-report/usage-text';

const { values, positionals } = parseArgs({ allowPositionals: true, options: { 'issue-file': { type: 'string' } } });

const accountId = process.env['CLOUDFLARE_ACCOUNT_ID'];
const token = process.env['CF_ANALYTICS_TOKEN'];
if (!accountId || !token) {
    console.log('::notice::CLOUDFLARE_ACCOUNT_ID / CF_ANALYTICS_TOKEN (permission: Account Analytics: Read) are not set; no usage report.');
    process.exit(0);
}

const day = positionals[0] ?? previousUtcDay(new Date());
if (!/^\d{4}-\d{2}-\d{2}$/u.test(day)) {
    console.error('The day must be written YYYY-MM-DD.');
    process.exit(1);
}

const results = await fetchUsage({ accountId, token, day });
const summary: UsageSummary = { day, metrics: measureUsage(results), scripts: requestsByScript(results.workers), failures: failuresOf(results) };
const markdown = formatSummary(summary);
console.log(markdown);

const { GITHUB_STEP_SUMMARY: stepSummary, GITHUB_OUTPUT: stepOutput, GITHUB_SERVER_URL: server, GITHUB_REPOSITORY: repository, GITHUB_RUN_ID: runId } = process.env;
if (stepSummary) { appendFileSync(stepSummary, markdown); }
for (const failure of summary.failures) {
    console.log(`::warning::${failure.dataset} could not be read: ${failure.error}`);
}

const over = metricsOverAlert(summary.metrics);
const issueFile = values['issue-file'];
if (over.length > 0 && issueFile !== undefined) {
    const runUrl = server && repository && runId ? `${server}/${repository}/actions/runs/${runId}` : undefined;
    writeFileSync(issueFile, formatIssueBody(summary, over, runUrl));
    if (stepOutput) { appendFileSync(stepOutput, `issue-title=${ISSUE_TITLE}\n`); }
}

if (summary.metrics.every(metric => metric.value === undefined)) {
    console.error('No dataset could be read: check CLOUDFLARE_ACCOUNT_ID and the token\'s permission (Account Analytics: Read).');
    process.exit(1);
}
