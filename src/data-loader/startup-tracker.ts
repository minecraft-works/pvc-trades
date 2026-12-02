/**
 * What the start of a visit waits for (ADR-026). The service worker answers a
 * page's first request with its stored copy, which may be days old: whatever
 * needs current data (an opened cart link is matched with the trades) waits
 * for the refresh that follows. Pure, so the decisions are unit tested.
 *
 * @module data-loader/startup-tracker
 */

/** Where the shop data shown after a load or refresh came from: the network, the service worker's stored copy, or no new data (the refresh failed) */
export type DataSource = 'fresh' | 'stored' | 'failed';

/** Tracks the start of a visit, see {@link createStartupTracker} */
export interface StartupTracker {
    /**
     * Note a load or a settled refresh
     * @param source - Where the data now shown came from
     * @param initial - True for the initial load, false for a refresh
     */
    advance: (source: DataSource, initial: boolean) => void;
    /**
     * Settles once the data is as current as the start of the visit gets: at a
     * load with fresh data, else once the first refresh has settled (with fresh
     * data, or failed)
     */
    whenFresh: () => Promise<void>;
}

/**
 * Create a tracker for one visit
 * @returns Tracker
 */
export function createStartupTracker(): StartupTracker {
    let loaded = false;
    let current = false;
    const freshWaiters: (() => void)[] = [];

    return {
        advance: (source, initial) => {
            loaded ||= initial;
            if (current || !loaded || (initial && source !== 'fresh')) { return; }
            current = true;
            for (const resolve of freshWaiters.splice(0)) { resolve(); }
        },
        whenFresh: () => (current ? Promise.resolve() : new Promise<void>((resolve) => { freshWaiters.push(resolve); })),
    };
}
