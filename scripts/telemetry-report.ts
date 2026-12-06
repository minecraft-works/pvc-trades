/**
 * Print the real-user monitoring report (ADR-028): p75 of the Core Web Vitals
 * per metric, device and build, and the most frequent errors. Reads the
 * Workers Analytics Engine dataset of workers/telemetry through the SQL API.
 * Not run in CI.
 *
 * Usage: `CLOUDFLARE_ACCOUNT_ID=… CF_ANALYTICS_TOKEN=… npm run telemetry:report [days]`
 * The token needs the permission "Account Analytics: Read". Builds named
 * `dev` (the dev server) are left out.
 */
import * as v from 'valibot';

const accountId = process.env['CLOUDFLARE_ACCOUNT_ID'];
const token = process.env['CF_ANALYTICS_TOKEN'];
if (!accountId || !token) {
    console.error('Set CLOUDFLARE_ACCOUNT_ID and CF_ANALYTICS_TOKEN (permission: Account Analytics: Read).');
    process.exit(1);
}

const days = Number(process.argv[2] ?? 7);
if (!Number.isInteger(days) || days < 1 || days > 90) {
    console.error('The number of days must be a whole number from 1 to 90.');
    process.exit(1);
}

const ResultSchema = v.object({ data: v.array(v.record(v.string(), v.unknown())) });

/** Blobs: 1 type, 2 name, 3 rating or error kind, 4 build, 5 device, 6 connection, 7 navigation, 8 message, 9 source */
const VITALS_QUERY = `
SELECT blob2 AS metric, blob5 AS device, blob4 AS build,
       quantileWeighted(0.75)(double1, _sample_interval) AS p75,
       sum(_sample_interval) AS views
FROM pvc_rum
WHERE blob1 = 'vital' AND blob4 != 'dev' AND timestamp > NOW() - INTERVAL '${String(days)}' DAY
GROUP BY metric, device, build
ORDER BY build DESC, metric, device`;

const ERRORS_QUERY = `
SELECT blob8 AS message, blob9 AS source, blob4 AS build, sum(_sample_interval) AS count
FROM pvc_rum
WHERE blob1 = 'err' AND blob4 != 'dev' AND timestamp > NOW() - INTERVAL '${String(days)}' DAY
GROUP BY message, source, build
ORDER BY count DESC
LIMIT 20`;

async function query(sql: string): Promise<Record<string, unknown>[]> {
    const response = await fetch(`https://api.cloudflare.com/client/v4/accounts/${accountId}/analytics_engine/sql`, {
        method: 'POST',
        headers: { Authorization: `Bearer ${token}` },
        body: sql,
    });
    if (!response.ok) {
        throw new Error(`Analytics Engine returned ${String(response.status)}: ${await response.text()}`);
    }
    const result = v.safeParse(ResultSchema, await response.json());
    if (!result.success) {
        throw new Error('Unexpected response from the Analytics Engine SQL API');
    }
    return result.output.data;
}

console.log(`Core Web Vitals, p75 over the last ${String(days)} days (views are extrapolated from the sample):`);
console.table(await query(VITALS_QUERY));
console.log(`Most frequent errors over the last ${String(days)} days:`);
console.table(await query(ERRORS_QUERY));
