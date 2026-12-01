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

/** What to do now with the data shown */
export interface StartupStep {
    /** Show the daily-deals dashboard */
    readonly showDashboard: boolean;
    /** Save a snapshot of the trades as the baseline of later visits (current data only) */
    readonly saveSnapshot: boolean;
}

/** Tracks the start of a visit, see {@link createStartupTracker} */
export interface StartupTracker {
    /**
     * Note a load or a settled refresh
     * @param source - Where the data now shown came from
     * @param initial - True for the initial load, false for a refresh
     * @returns What to do now
     */
    advance: (source: DataSource, initial: boolean) => StartupStep;
    /**
     * Settles once the data is as current as the start of the visit gets: at a
     * load with fresh data, else once the first refresh has settled (with fresh
     * data, or failed); at once when it already has
     */
    whenFresh: () => Promise<void>;
}

/**
 * Create a tracker for one visit. The dashboard shows once: at load with
 * current data, else after the first refresh (with older data when that
 * refresh fails, so the visit still gets it). A snapshot is only saved
 * from current data, once.
 * @returns Tracker
 */
export function createStartupTracker(): StartupTracker {
    let loaded = false;
    let dashboardShown = false;
    let snapshotSaved = false;
    const freshWaiters: (() => void)[] = [];

    return {
        advance: (source, initial) => {
            if (initial) { loaded = true; }
            if (!loaded) { return { showDashboard: false, saveSnapshot: false }; }
            const fresh = source === 'fresh';
            const showDashboard = !dashboardShown && (fresh || !initial);
            const saveSnapshot = !snapshotSaved && fresh;
            dashboardShown ||= showDashboard;
            snapshotSaved ||= saveSnapshot;
            // The dashboard shows at the same moment: the first data that is as current as it gets
            if (dashboardShown) {
                for (const resolve of freshWaiters.splice(0)) { resolve(); }
            }
            return { showDashboard, saveSnapshot };
        },
        whenFresh: () => (dashboardShown ? Promise.resolve() : new Promise<void>((resolve) => { freshWaiters.push(resolve); })),
    };
}
