/**
 * New Trades Client
 *
 * Fetches the trades that appeared in the last 24 hours from the history
 * Worker's `/new-trades` (ADR-034) and again soon after each hourly snapshot
 * (snapshot-updates.ts) while the page is visible. Loaded on demand after the
 * first data load (app/history-updates.ts), so it stays out of the initial bundle.
 *
 * @module history/new-trades-client
 */

import * as v from 'valibot';

import type { VisibilityPoller, VisibilitySource } from '../polling/visibility-poller.js';
import { followSnapshots, serverTimeOf,type SnapshotAnswer } from './snapshot-updates.js';
import { TRENDS_SCHEDULE } from './trends-schedule.js';

/** Response of `GET /new-trades`: the keys of the trades first seen in the 24 hours up to the snapshot `to` */
const NewTradesSchema = v.looseObject({
    to: v.number(),
    keys: v.array(v.string()),
});

/** An answer of `/new-trades` */
export interface NewTradesAnswer extends SnapshotAnswer {
    /** Trade keys (`getTradeKey()`) of the new trades */
    readonly keys: readonly string[];
}

/**
 * Fetch the new trades. Revalidates with the Worker instead of taking the
 * browser's cached copy, which may be from the snapshot before.
 * @param baseUrl - Base URL of the history Worker (`historyUrl` in config.json)
 * @param send - Fetch, injected for tests
 * @returns The new trades and server time, or undefined when the Worker is unreachable, fails or answers nonsense
 */
export async function fetchNewTrades(baseUrl: string, send: typeof fetch = fetch): Promise<NewTradesAnswer | undefined> {
    try {
        const response = await send(new URL('new-trades', baseUrl).href, { cache: 'no-cache' });
        if (!response.ok) { return undefined; }
        const parsed = v.safeParse(NewTradesSchema, await response.json());
        return parsed.success ? { to: parsed.output.to, keys: parsed.output.keys, serverTime: serverTimeOf(response) } : undefined;
    } catch {
        return undefined;
    }
}

/** The new trades of one snapshot, as the app takes them (see `ServerNewTrades` in data-loader/new-trade-keys.ts) */
export interface NewTradesUpdate {
    /** Trade keys of the new trades */
    readonly keys: readonly string[];
    /**
     * Trades the app saw appear up to this time (its own clock, ms) were in the
     * snapshot: one snapshot interval before it, on the server's clock
     */
    readonly coveredBefore: number;
}

/** Options for {@link startNewTradeUpdates} */
export interface NewTradeUpdatesOptions {
    /** Base URL of the history Worker */
    readonly baseUrl: string;
    /** Called with each new snapshot's new trades, and with undefined when the ones shown got too old */
    readonly onChange: (update: NewTradesUpdate | undefined) => void;
    /** Injected for tests */
    readonly fetch?: typeof fetch;
    /** Injected for tests */
    readonly document?: VisibilitySource;
    /** Current time in milliseconds, injected for tests */
    readonly now?: () => number;
}

/**
 * Fetch the new trades now and again after each snapshot, while the page is
 * visible. An answer older than {@link TRENDS_SCHEDULE.NEW_TRADES_MAX_AGE_MS}
 * (the snapshot job stopped) is not used; until one arrives, or when the
 * Worker fails, the app keeps its own comparison.
 * @param options - Worker URL, change callback and test seams
 * @returns The poller (started), to stop the updates
 */
export function startNewTradeUpdates(options: NewTradeUpdatesOptions): VisibilityPoller {
    const clientNow = options.now ?? Date.now;
    return followSnapshots({
        load: () => fetchNewTrades(options.baseUrl, options.fetch),
        maxAgeMs: TRENDS_SCHEDULE.NEW_TRADES_MAX_AGE_MS,
        onChange: (answer) => {
            if (!answer) { options.onChange(undefined); return; }
            // The snapshot job read the feed after `to`: whatever appeared an interval before it is in there
            const offset = answer.serverTime === undefined ? 0 : answer.serverTime - clientNow();
            options.onChange({ keys: answer.keys, coveredBefore: answer.to * 1000 - TRENDS_SCHEDULE.SNAPSHOT_INTERVAL_MS - offset });
        },
        ...(options.document && { document: options.document }),
        ...(options.now && { now: options.now }),
    });
}
