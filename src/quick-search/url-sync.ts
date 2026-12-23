/**
 * Keeps the Buying/Paying search and the search scope in the URL
 * (`?buy=…&pay=…&lens=…&paylens=…&owner=…&shop=…&filters=…`), so probes can
 * be bookmarked or shared and Back/Forward step between earlier probes.
 *
 * While typing, the current history entry is updated in place; once a search
 * has been unchanged for a moment it is "settled" and the next change starts
 * a new history entry.
 *
 * @module quick-search/url-sync
 */

import { QUICK_SEARCH } from '../constants/thresholds.js';
import { buildSearchHref, readSearchTerms } from '../search/query.js';
import { buildScopeHref, isScopeActive, readScope, type SearchScope } from '../search/scope.js';

/** Search state kept in the URL */
export interface UrlSearchState {
    readonly buy: string;
    readonly pay: string;
    readonly scope: SearchScope;
}

/** Dependencies from the host module */
export interface UrlSyncDeps {
    /** Current raw search terms and scope */
    getState: () => UrlSearchState;
    /** Put the state into the search fields; `runSearch` re-runs the search */
    applyState: (state: UrlSearchState, runSearch: boolean) => void;
    /** Close the open field menus */
    closeMenus: () => void;
}

/** Public API */
export interface UrlSync {
    /** Record the current search terms in the URL (call after each search) */
    record: () => void;
    /**
     * A field menu opened. On a touch screen it takes a history entry of its
     * own, so Back (the gesture or button) closes the menu and keeps the picks
     * instead of stepping to the previous search.
     */
    menuOpened: () => void;
    /** A field menu closed by some other means than Back */
    menuClosed: () => void;
    /**
     * The next search belongs to the history entry just made (a view's, as
     * Collectables' "N trades →" goes to the Trades view): it replaces that
     * entry instead of pushing one more, so one Back undoes both
     */
    joinTopEntry: () => void;
    /**
     * The next search is a step of its own (made by a click: a row menu's
     * Buy, a shop's trades), even right after typing: it never replaces the
     * typed search's entry, so Back returns to it
     */
    startStep: () => void;
}

function readState(search: string): UrlSearchState {
    return { ...readSearchTerms(search), scope: readScope(search) };
}

/**
 * The address of a search
 * @param base - The address it goes in (its fragment and other parameters stay)
 * @param state - The search's terms and scope
 * @returns The address with them
 */
function searchHref(base: string, state: UrlSearchState): string {
    return buildScopeHref(buildSearchHref(base, state.buy, state.pay), state.scope);
}

/**
 * Restore search terms from the URL and keep them in sync.
 * @param deps - Host callbacks
 * @returns URL sync handler
 */
export function createUrlSync(deps: UrlSyncDeps): UrlSync {
    let settled = true;
    let settleTimer: ReturnType<typeof setTimeout> | undefined;
    // While a menu is open on a touch screen the top history entry belongs to it and holds the search as it is
    let menuEntry = false;
    let menuHref = '';
    let openedAt = '';
    // The top entry is a copy of the one below, left by a menu that changed nothing; the next search reuses it
    let spareEntry = false;

    const initial = readState(globalThis.location.search);
    if (initial.buy || initial.pay || isScopeActive(initial.scope)) {
        deps.applyState(initial, false);
    }

    globalThis.addEventListener('popstate', () => {
        clearTimeout(settleTimer);
        settled = true;
        spareEntry = false;
        if (menuEntry) {
            // Back went past the menu's entry: close the menu and put the search it holds back on top
            menuEntry = false;
            const previous = globalThis.location.href;
            deps.closeMenus();
            if (menuHref !== previous) { history.pushState(undefined, '', menuHref); }
            return;
        }
        // Back or Forward to an entry of the search shown (a view's, a modal's): nothing to put in or run again, so
        // the rows, the map and the focus stay as they are
        const entry = globalThis.location.href;
        if (searchHref(entry, deps.getState()) === entry) { return; }
        deps.applyState(readState(globalThis.location.search), true);
    });

    function record(): void {
        const href = searchHref(globalThis.location.href, deps.getState());
        if (href === globalThis.location.href) { return; }

        if (menuEntry) {
            history.replaceState(history.state, '', href);
            menuHref = href;
            return;
        }
        if (settled && !spareEntry) {
            history.pushState(undefined, '', href);
            settled = false;
        } else {
            // The entry's own state (a view's) stays
            history.replaceState(history.state, '', href);
        }
        spareEntry = false;
        clearTimeout(settleTimer);
        settleTimer = setTimeout(() => { settled = true; }, QUICK_SEARCH.HISTORY_SETTLE_MS);
    }

    function menuOpened(): void {
        if (menuEntry || !globalThis.matchMedia('(pointer: coarse)').matches) { return; }
        menuEntry = true;
        menuHref = globalThis.location.href;
        openedAt = menuHref;
        if (!spareEntry) { history.pushState(undefined, '', menuHref); }
        spareEntry = false;
        clearTimeout(settleTimer);
    }

    function menuClosed(): void {
        if (!menuEntry) { return; }
        menuEntry = false;
        // Nothing searched: leave the entry for the next search or menu instead of
        // going back, which would race with a search that follows the closing
        spareEntry = menuHref === openedAt;
        settled = true;
    }

    return {
        record,
        menuOpened,
        menuClosed,
        joinTopEntry: () => {
            spareEntry = true;
            settled = true;
        },
        startStep: () => {
            clearTimeout(settleTimer);
            spareEntry = false;
            settled = true;
        },
    };
}
