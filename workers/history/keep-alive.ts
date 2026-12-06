/**
 * Makes sure every hour gets its price history snapshot (ADR-029). GitHub's
 * schedule of the snapshot workflow (.github/workflows/history-snapshot.yml,
 * :17) is best effort: runs come late or not at all, sometimes for hours,
 * and it is turned off after 60 days without repository activity. The
 * history Worker's hourly Cron (:40) calls {@link keepSnapshotsRunning}: when
 * the current hour has no snapshot yet, it starts the workflow, unless a run
 * is on its way or already ran this hour. A second run in the same hour writes nothing
 * (scripts/history/snapshot-job.ts), so a late scheduled run does no harm.
 *
 * Needs the `GITHUB_DISPATCH_TOKEN` secret (a fine-grained token with
 * "Actions: read and write" on the repository); without it this does nothing
 * and only GitHub's schedule remains.
 */

import * as v from 'valibot';

/** The part of a D1 database binding used here (see `D1Database` in index.ts) */
interface SnapshotDatabase {
    prepare: (query: string) => { all: () => Promise<{ results: readonly Record<string, unknown>[] }> };
}

/** Bindings used here */
interface KeepAliveEnv {
    readonly DB: SnapshotDatabase;
    /** `owner/name` of the repository with the workflow */
    readonly GITHUB_REPOSITORY?: string;
    /** Fine-grained token with "Actions: read and write" on that repository (a Worker secret) */
    readonly GITHUB_DISPATCH_TOKEN?: string;
}

/** What {@link keepSnapshotsRunning} found or did */
export type KeepAliveOutcome = 'not-configured' | 'current' | 'left-alone' | 'has-run' | 'dispatched' | 'enabled';

const WORKFLOW_FILE = 'history-snapshot.yml';
const WORKFLOW_REF = 'main';
/** Snapshots are stamped with the start of their hour (UTC) */
const SECONDS_PER_HOUR = 3600;
/**
 * Latest runs read to find one that is on its way. The workflow's concurrency
 * group allows one running and one pending run, and runs come newest first.
 */
const RECENT_RUNS = 5;

/** The part of GitHub's workflow answer used here */
const WorkflowSchema = v.looseObject({ state: v.string() });

/** The part of GitHub's workflow runs answer used here */
const RunsSchema = v.looseObject({ workflow_runs: v.array(v.looseObject({ status: v.nullable(v.string()), created_at: v.string() })) });

/**
 * Time of the latest snapshot of any model
 * @param database - Database
 * @returns Unix seconds, 0 without a snapshot
 */
async function latestSnapshot(database: SnapshotDatabase): Promise<number> {
    const { results } = await database.prepare('SELECT max(ts) AS latest FROM snapshot').all();
    const latest = results[0]?.['latest'];
    return typeof latest === 'number' ? latest : 0;
}

/** Method and body of a GitHub API request */
interface GitHubRequest {
    readonly method: string;
    readonly body?: string;
}

/**
 * Call GitHub's REST API
 * @param url - Endpoint
 * @param token - Token
 * @param init - Method and body
 * @returns The response; rejects when it is not a success
 */
async function gitHub(url: string, token: string, init: GitHubRequest): Promise<Response> {
    const response = await fetch(url, {
        ...init,
        headers: {
            Accept: 'application/vnd.github+json',
            Authorization: `Bearer ${token}`,
            'User-Agent': 'pvc-history-worker',
            'X-GitHub-Api-Version': '2022-11-28',
        },
    });
    if (!response.ok) { throw new Error(`GitHub ${init.method} ${url}: HTTP ${String(response.status)}`); }
    return response;
}

/**
 * Whether the hour already has its run: one of the workflow's latest runs is
 * queued, waiting or in progress (any status but `completed`), or started in
 * this hour and ended without a snapshot (it failed, which shows in Actions
 * and the failure mail; another run would only double that). One request: the
 * API filters on one status only.
 * @param workflowUrl - The workflow's API URL
 * @param token - Token
 * @param hourStart - Start of the current hour in unix seconds
 * @returns True when a run is on its way or ran this hour
 */
async function hasRunThisHour(workflowUrl: string, token: string, hourStart: number): Promise<boolean> {
    const response = await gitHub(`${workflowUrl}/runs?per_page=${String(RECENT_RUNS)}&exclude_pull_requests=true`, token, { method: 'GET' });
    const parsed = v.safeParse(RunsSchema, await response.json());
    // Unreadable: start a run, a second one in the hour writes nothing
    if (!parsed.success) { return false; }
    return parsed.output.workflow_runs.some(run => run.status !== 'completed' || Date.parse(run.created_at) / 1000 >= hourStart);
}

/**
 * Start the snapshot workflow when the current hour has no snapshot yet. A
 * workflow GitHub turned off for inactivity is turned on first (a turned-off
 * workflow can't be dispatched); one that someone turned off is left alone.
 * Makes no GitHub request while the hour's snapshot is there.
 * @param env - Database, repository and token
 * @param now - Current time in unix seconds
 * @returns What it found or did; rejects when GitHub's API fails
 */
export async function keepSnapshotsRunning(env: KeepAliveEnv, now: number): Promise<KeepAliveOutcome> {
    const token = env.GITHUB_DISPATCH_TOKEN;
    const repository = env.GITHUB_REPOSITORY;
    if (!token || !repository) { return 'not-configured'; }
    const hourStart = now - (now % SECONDS_PER_HOUR);
    if (await latestSnapshot(env.DB) >= hourStart) { return 'current'; }

    const workflowUrl = `https://api.github.com/repos/${repository}/actions/workflows/${WORKFLOW_FILE}`;
    const response = await gitHub(workflowUrl, token, { method: 'GET' });
    const parsed = v.safeParse(WorkflowSchema, await response.json());
    const state = parsed.success ? parsed.output.state : undefined;
    let outcome: KeepAliveOutcome = 'dispatched';
    if (state === 'disabled_inactivity') {
        await gitHub(`${workflowUrl}/enable`, token, { method: 'PUT' });
        outcome = 'enabled';
    } else if (state !== 'active') {
        return 'left-alone';
    } else if (await hasRunThisHour(workflowUrl, token, hourStart)) {
        return 'has-run';
    }
    await gitHub(`${workflowUrl}/dispatches`, token, { method: 'POST', body: JSON.stringify({ ref: WORKFLOW_REF }) });
    return outcome;
}