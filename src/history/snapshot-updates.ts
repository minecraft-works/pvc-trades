/**
 * Snapshot Updates
 *
 * Follows the hourly snapshots of the history Worker (ADR-029, ADR-034):
 * fetches an answer at once and again soon after each snapshot
 * (trends-schedule.ts) while the page is visible, and drops it once it is too
 * old. Shared by the trend arrows (trends-client.ts) and the new trades
 * (new-trades-client.ts); loaded with them, out of the initial bundle.
 *
 * @module history/snapshot-updates
 */

import { createVisibilityPoller, type VisibilityPoller, type VisibilitySource } from '../polling/visibility-poller.js';
import { isStaleTrend, nextTrendsFetchAt, TRENDS_SCHEDULE } from './trends-schedule.js';

/** An answer of the history Worker for one snapshot */
export interface SnapshotAnswer {
    /** Snapshot time, unix seconds (0 without a snapshot) */
    readonly to: number;
    /**
     * The server's time from the `Date` header (milliseconds), undefined
     * without one. An edge-cached answer may carry the time it was made: off by
     * at most the cache lifetime (6 minutes), against client clocks off by hours.
     */
    readonly serverTime: number | undefined;
}

/** Options for {@link followSnapshots} */
export interface FollowSnapshotsOptions<T extends SnapshotAnswer> {
    /** Fetch the latest answer; undefined when the Worker is unreachable, fails or answers nonsense */
    readonly load: () => Promise<T | undefined>;
    /** Answers whose snapshot is older than this are not shown, and dropped once they get that old */
    readonly maxAgeMs: number;
    /** Called with the answer of each new snapshot, and with undefined when the one shown got too old */
    readonly onChange: (answer: T | undefined) => void;
    /** Called after a fetch that brought nothing new: a failure, nonsense, an old or an unchanged answer */
    readonly onMiss?: () => void;
    /** Injected for tests */
    readonly document?: VisibilitySource;
    /** Current time in milliseconds, injected for tests */
    readonly now?: () => number;
}

/**
 * The server's time of a response
 * @param response - Response of the history Worker
 * @returns Its `Date` header in milliseconds, undefined without a valid one
 */
export function serverTimeOf(response: Response): number | undefined {
    const time = new Date(response.headers.get('Date') ?? '').getTime();
    return Number.isFinite(time) ? time : undefined;
}

/**
 * Fetch now and again after each snapshot, while the page is visible; drop
 * the answer once it is too old (checked at once when the page is shown
 * again). Timing uses the server's clock, estimated from each answer, so a
 * client clock that is off neither keeps old answers nor hides new ones.
 * @param options - Loader, maximum age, change callback and test seams
 * @returns The poller (started), to stop the updates
 */
export function followSnapshots<T extends SnapshotAnswer>(options: FollowSnapshotsOptions<T>): VisibilityPoller {
    const clientNow = options.now ?? Date.now;
    // Server time minus client time
    let offset = 0;
    const now = (): number => clientNow() + offset;
    const isStale = (to: number): boolean => isStaleTrend(to, now(), options.maxAgeMs);
    let due = 0;
    let shown: number | undefined;
    let misses = 0;

    const poller = createVisibilityPoller({
        intervalMs: TRENDS_SCHEDULE.CHECK_MS,
        ...(options.document && { document: options.document }),
        run: async () => {
            if (shown !== undefined && isStale(shown)) {
                shown = undefined;
                options.onChange(undefined);
            }
            if (now() < due) { return; }
            const answer = await options.load();
            if (answer?.serverTime !== undefined) { offset = answer.serverTime - clientNow(); }
            if (answer && !isStale(answer.to) && (shown === undefined || answer.to > shown)) {
                shown = answer.to;
                misses = 0;
                options.onChange(answer);
            } else {
                misses++;
                options.onMiss?.();
            }
            due = nextTrendsFetchAt({ to: shown, now: now(), misses });
        },
    });
    poller.start();
    void poller.pollNow();
    return poller;
}
