import { afterEach, describe, expect, test, vi } from 'vitest';

import { keepSnapshotsRunning } from './keep-alive.js';

const HOUR = 3600;
/** 12:30 on some day, unix seconds */
const NOW = 1_800_000_000 - (1_800_000_000 % HOUR) + 30 * 60;
const HOUR_START = NOW - 30 * 60;
const WORKFLOW = 'https://api.github.com/repos/minecraft-works/pvc-trades/actions/workflows/history-snapshot.yml';

function database(latest: number | undefined): { prepare: () => { all: () => Promise<{ results: Record<string, unknown>[] }> } } {
    return { prepare: () => ({ all: () => Promise.resolve({ results: [{ latest }] }) }) };
}

function env(latest: number | undefined): Parameters<typeof keepSnapshotsRunning>[0] {
    return { DB: database(latest), GITHUB_REPOSITORY: 'minecraft-works/pvc-trades', GITHUB_DISPATCH_TOKEN: 'token' };
}

function iso(unixSeconds: number): string {
    return new Date(unixSeconds * 1000).toISOString();
}

/**
 * Stub GitHub's API: it answers the workflow's state and its recent runs
 * @param state - The workflow's state
 * @param runs - Its recent runs
 * @returns Every request made, in order
 */
function stubGitHub(state: string, runs: { status: string | null; created_at: string }[] = []): { method: string; url: string; body?: string }[] {
    const requests: { method: string; url: string; body?: string }[] = [];
    vi.stubGlobal('fetch', vi.fn((url: string, init: RequestInit) => {
        const method = init.method ?? 'GET';
        requests.push({ method, url, ...(typeof init.body === 'string' && { body: init.body }) });
        if (method === 'GET' && url === WORKFLOW) { return Promise.resolve(Response.json({ state })); }
        if (method === 'GET') { return Promise.resolve(Response.json({ workflow_runs: runs })); }
        return Promise.resolve(new Response(undefined, { status: 204 }));
    }));
    return requests;
}

describe('keepSnapshotsRunning', () => {
    afterEach(() => {
        vi.unstubAllGlobals();
    });

    test('does nothing without a token or repository', async () => {
        const requests = stubGitHub('active');
        expect(await keepSnapshotsRunning({ DB: database(0) }, NOW)).toBe('not-configured');
        expect(await keepSnapshotsRunning({ DB: database(0), GITHUB_REPOSITORY: 'a/b' }, NOW)).toBe('not-configured');
        expect(requests).toEqual([]);
    });

    test('asks GitHub nothing while the hour has its snapshot', async () => {
        const requests = stubGitHub('active');
        expect(await keepSnapshotsRunning(env(HOUR_START), NOW)).toBe('current');
        expect(requests).toEqual([]);
    });

    test('starts the workflow on main when the hour has no snapshot and no run', async () => {
        const requests = stubGitHub('active', [{ status: 'completed', created_at: iso(HOUR_START - 600) }]);
        expect(await keepSnapshotsRunning(env(HOUR_START - HOUR), NOW)).toBe('dispatched');
        expect(requests.at(-1)).toEqual({ method: 'POST', url: `${WORKFLOW}/dispatches`, body: '{"ref":"main"}' });
    });

    test('also starts it without any snapshot', async () => {
        stubGitHub('active');
        expect(await keepSnapshotsRunning(env(undefined), NOW)).toBe('dispatched');
    });

    test.each([
        ['a run is on its way', { status: 'queued', created_at: iso(HOUR_START - 600) }],
        ['a run started this hour and failed', { status: 'completed', created_at: iso(HOUR_START + 60) }],
    ])('leaves it when %s', async (_case, run) => {
        const requests = stubGitHub('active', [run]);
        expect(await keepSnapshotsRunning(env(HOUR_START - HOUR), NOW)).toBe('has-run');
        expect(requests.some(request => request.method === 'POST')).toBe(false);
    });

    test('turns on a workflow GitHub turned off for inactivity, then starts it', async () => {
        const requests = stubGitHub('disabled_inactivity');
        expect(await keepSnapshotsRunning(env(0), NOW)).toBe('enabled');
        expect(requests.map(request => `${request.method} ${request.url}`)).toEqual([
            `GET ${WORKFLOW}`, `PUT ${WORKFLOW}/enable`, `POST ${WORKFLOW}/dispatches`,
        ]);
    });

    test('leaves alone a workflow someone turned off', async () => {
        const requests = stubGitHub('disabled_manually');
        expect(await keepSnapshotsRunning(env(0), NOW)).toBe('left-alone');
        expect(requests).toHaveLength(1);
    });

    test('rejects when GitHub fails', async () => {
        vi.stubGlobal('fetch', vi.fn(() => Promise.resolve(new Response(undefined, { status: 500 }))));
        await expect(keepSnapshotsRunning(env(0), NOW)).rejects.toThrow('HTTP 500');
    });
});
