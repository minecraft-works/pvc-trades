/**
 * Keeps the hourly snapshot workflow (.github/workflows/history-snapshot.yml)
 * running (ADR-029). GitHub turns off the schedules of a public repository
 * after 60 days without activity, and the history would silently stop. The
 * history Worker's hourly Cron calls {@link keepSnapshotsRunning}: when the
 * latest snapshot is older than {@link STALE_AFTER_SECONDS} and GitHub turned
 * the workflow off for inactivity, it turns it on again and runs it once.
 *
 * Needs the `GITHUB_DISPATCH_TOKEN` secret (a fine-grained token with
 * "Actions: write" on the repository); without it this does nothing.
 */

/** The part of a D1 database binding used here (see `D1Database` in index.ts) */
interface SnapshotDatabase {
    prepare: (query: string) => { all: () => Promise<{ results: readonly Record<string, unknown>[] }> };
}

/** Bindings used here */
interface KeepAliveEnv {
    readonly DB: SnapshotDatabase;
    /** `owner/name` of the repository with the workflow */
    readonly GITHUB_REPOSITORY?: string;
    /** Fine-grained token with "Actions: write" on that repository (a Worker secret) */
    readonly GITHUB_DISPATCH_TOKEN?: string;
}

/** What {@link keepSnapshotsRunning} found or did */
type KeepAliveOutcome = 'not-configured' | 'current' | 'left-alone' | 'dispatched';

const WORKFLOW_FILE = 'history-snapshot.yml';
const WORKFLOW_REF = 'main';
/** The workflow runs hourly; GitHub's schedules can run late, so a few missed runs are normal */
const STALE_AFTER_SECONDS = 3 * 3600;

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
 * Turn the snapshot workflow on again and run it when GitHub turned it off for
 * inactivity and the history has stopped. A workflow that is on (its runs may
 * fail; that shows in Actions) or that someone turned off is left alone.
 * @param env - Database, repository and token
 * @param now - Current time in unix seconds
 * @returns What it found or did; rejects when GitHub's API fails
 */
export async function keepSnapshotsRunning(env: KeepAliveEnv, now: number): Promise<KeepAliveOutcome> {
    const token = env.GITHUB_DISPATCH_TOKEN;
    const repository = env.GITHUB_REPOSITORY;
    if (!token || !repository) { return 'not-configured'; }
    if (now - await latestSnapshot(env.DB) < STALE_AFTER_SECONDS) { return 'current'; }

    const workflowUrl = `https://api.github.com/repos/${repository}/actions/workflows/${WORKFLOW_FILE}`;
    const response = await gitHub(workflowUrl, token, { method: 'GET' });
    const workflow: unknown = await response.json();
    const state = typeof workflow === 'object' && workflow !== null && 'state' in workflow ? workflow.state : undefined;
    if (state !== 'disabled_inactivity') { return 'left-alone'; }

    // A turned-off workflow can't be dispatched
    await gitHub(`${workflowUrl}/enable`, token, { method: 'PUT' });
    await gitHub(`${workflowUrl}/dispatches`, token, { method: 'POST', body: JSON.stringify({ ref: WORKFLOW_REF }) });
    return 'dispatched';
}
