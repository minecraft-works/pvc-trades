/**
 * What the start of a visit does with the shop data it gets (ADR-026). The
 * service worker answers a page's first request with its stored copy, which
 * may be days old: the daily-deals dashboard (which compares with the
 * previous visit) and the snapshot it saves for later visits wait for the
 * refresh that follows. Pure, so the decisions are unit tested.
 *
 * @module data-loader/startup-tracker
 */

/** Where the shop data shown after a load or refresh came from: the network, the service worker's stored copy, or no new data (the refresh failed) */
export type DataSource = 'fresh' | 'stored' | 'failed';

/** Show the daily-deals dashboard now; `saveSnapshot`: also save the trades as the baseline of later visits (current data only) */
export interface StartupStep {
    readonly saveSnapshot: boolean;
}

/** Tracks the start of a visit, see {@link createStartupTracker} */
export interface StartupTracker {
    /**
     * Note a load or a settled refresh
     * @param source - Where the data now shown came from
     * @param initial - True for the initial load, false for a refresh
     * @returns The dashboard step to take now, or undefined for none
     */
    advance: (source: DataSource, initial: boolean) => StartupStep | undefined;
    /**
     * Settles once the data is as current as the start of the visit gets: at a
     * load with fresh data, else once the first refresh has settled (with fresh
     * data, or failed)
     */
    whenFresh: () => Promise<void>;
}

/**
 * Create a tracker for one visit. The dashboard shows once: at load with
 * current data, else after the first refresh, saving a snapshot only when
 * that refresh brought current data (a failed one still shows the dashboard).
 * @returns Tracker
 */
export function createStartupTracker(): StartupTracker {
    let loaded = false;
    let shown = false;
    const freshWaiters: (() => void)[] = [];

    return {
        advance: (source, initial) => {
            loaded ||= initial;
            const show = !shown && loaded && (!initial || source === 'fresh');
            if (show) {
                // The dashboard shows at the moment the data is as current as it gets
                shown = true;
                for (const resolve of freshWaiters.splice(0)) { resolve(); }
            }
            return show ? { saveSnapshot: source === 'fresh' } : undefined;
        },
        whenFresh: () => (shown ? Promise.resolve() : new Promise<void>((resolve) => { freshWaiters.push(resolve); })),
    };
}
