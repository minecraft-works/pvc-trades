/**
 * The view tabs under the search fields (ADR-058): Trades, Art (map art),
 * Collectables and Map show the same search's results each its own way (and
 * Route the live route while navigating), in place of
 * the trade table; the search, its pills and the header's tools stay. The
 * address names the view (`#map-art`, none for the trades): a tab click (or
 * a row's click, to the Map view on its shop) is a history entry, so Back
 * goes to the view before, and so does the view's ✕ or Escape. The other views load on
 * demand and enable their tab with what shows and hides them; until then the
 * tab is disabled and an address naming it waits. Each tab counts what the
 * search has there while it narrows (text or a pill).
 *
 * @module app/views-setup
 */

import { VIEW_TIMING } from '../constants/thresholds.js';
import type { ShopPosition } from '../map/result-shops.js';
import { isScopeActive } from '../search/scope.js';
import { searchScopeStore } from '../stores/index.js';
import type { Trade } from '../types.js';
import { isPlainKey, isTransientView, parseViewHash, readViewEntry, stepView, type ViewEntryState, viewHash, type ViewId, VIEWS } from '../views/views.js';
import type { App, ViewHandler, Views } from './app.js';
import { getInputValue, SEARCH_GIVE_ID, SEARCH_WANT_ID } from './dom.js';

/** What the views share */
interface ViewsState {
    /** The view shown */
    current: ViewId;
    readonly handlers: Map<ViewId, ViewHandler>;
    readonly counters: Map<ViewId, (trades: readonly Trade[]) => number | undefined>;
    /** Where the trades were scrolled to when another view showed */
    tradesScroll: number;
    /** The counts and the view's redraw waiting for an idle moment after a search */
    pending: number | undefined;
}

/**
 * A view's tab
 * @param view - The view
 * @returns Its button, if the page has it
 */
function tabOf(view: ViewId): HTMLButtonElement | undefined {
    return document.querySelector<HTMLButtonElement>(`#view-tab-${view}`) ?? undefined;
}

/**
 * The views whose tabs can be chosen, in the tabs' order
 * @returns The views
 */
function enabledViews(): readonly ViewId[] {
    return VIEWS.filter(view => tabOf(view)?.disabled === false);
}

/**
 * Mark the shown view's tab as chosen; it alone is in the Tab order
 * @param current - The view shown
 */
function markTabs(current: ViewId): void {
    for (const view of VIEWS) {
        const tab = tabOf(view);
        if (!tab) { continue; }
        tab.setAttribute('aria-selected', String(view === current));
        tab.tabIndex = view === current ? 0 : -1;
    }
}

/**
 * Show a view in place of the one shown: the trades come back where they were scrolled to
 * @param app - The app's handlers
 * @param state - The views' state
 * @param view - The view to show
 * @param shop - The shop the Map view opens on (a row's)
 */
function switchTo(app: App, state: ViewsState, view: ViewId, shop?: ShopPosition): void {
    const previous = state.current;
    if (view === previous) { return; }
    const main = document.querySelector('main');
    if (previous === 'trades') { state.tradesScroll = globalThis.scrollY; }
    state.handlers.get(previous)?.hide();
    state.current = view;
    markTabs(view);
    document.documentElement.dataset['view'] = view;
    if (view === 'trades') {
        if (main) { main.hidden = false; }
        app.renderer.refreshRows();
        globalThis.scrollTo(0, state.tradesScroll);
        return;
    }
    if (main) { main.hidden = true; }
    globalThis.scrollTo(0, 0);
    // Where the view starts under the search (the header and its margin): the Map view fits the window below it,
    // and a gallery's titles stick at the header's foot
    const header = document.querySelector('body > header');
    if (header) {
        const bottom = header.getBoundingClientRect().bottom;
        const style = document.documentElement.style;
        style.setProperty('--view-header-bottom', `${String(Math.round(bottom))}px`);
        style.setProperty('--view-top', `${String(Math.round(bottom + Number.parseFloat(getComputedStyle(header).marginBottom)))}px`);
    }
    state.handlers.get(view)?.show(shop);
}

/**
 * Show the view the address names, once its tab can be chosen; the trades for an address naming none
 * @param app - The app's handlers
 * @param state - The views' state
 */
function follow(app: App, state: ViewsState): void {
    const named = parseViewHash(globalThis.location.hash) ?? 'trades';
    if (named !== 'trades' && !state.handlers.has(named)) {
        // The Route view after navigation ended (Forward, a reload): the trades, in the same entry
        if (isTransientView(named)) {
            const { pathname, search } = globalThis.location;
            history.replaceState(undefined, '', `${pathname}${search}`);
            switchTo(app, state, 'trades');
        }
        // A view whose code isn't in yet shows when it enables its tab
        return;
    }
    // Forward, or a reload, to the Map view opened on a row's shop opens on it again
    switchTo(app, state, named, readViewEntry(history.state)?.shop);
}

/**
 * Show a view and give it a history entry, which knows the view before (for the view's ✕)
 * @param app - The app's handlers
 * @param state - The views' state
 * @param view - The view
 * @param shop - The shop the Map view opens on (a row's)
 */
function choose(app: App, state: ViewsState, view: ViewId, shop?: ShopPosition): void {
    if (view === state.current) { return; }
    const { pathname, search } = globalThis.location;
    const entry: ViewEntryState = shop ? { viewBack: state.current, shop } : { viewBack: state.current };
    history.pushState(entry, '', `${pathname}${search}${viewHash(view)}`);
    // A view whose code isn't in yet shows (on the entry's shop) when it enables its tab
    if (view !== 'trades' && !state.handlers.has(view)) { return; }
    switchTo(app, state, view, shop);
}

/**
 * Leave the view shown: Back, when the entry before is the view this page came from; else to the trades
 * @param app - The app's handlers
 * @param state - The views' state
 */
function leave(app: App, state: ViewsState): void {
    if (state.current === 'trades') { return; }
    if (readViewEntry(history.state) === undefined) {
        choose(app, state, 'trades');
    } else {
        history.back();
    }
}

/**
 * Whether the search narrows the trades: a field has text or a pill is on
 * @returns True when it does
 */
function isNarrowed(): boolean {
    return getInputValue(SEARCH_WANT_ID) !== '' || getInputValue(SEARCH_GIVE_ID) !== '' || isScopeActive(searchScopeStore.get());
}

/**
 * Write each tab's count: what the search has there, while it narrows
 * @param app - The app's handlers
 * @param state - The views' state
 */
function updateCounts(app: App, state: ViewsState): void {
    const narrowed = isNarrowed();
    const trades = narrowed ? app.renderer.getResults().map(result => result.trade) : [];
    for (const view of VIEWS) {
        const count = narrowed ? state.counters.get(view)?.(trades) : undefined;
        const label = tabOf(view)?.querySelector('.view-tab-count');
        if (label) { label.textContent = count === undefined ? '' : String(count); }
    }
}

/**
 * Wire the tabs: a click or Enter shows a view, the arrows, Home and End move along them
 * @param app - The app's handlers
 * @param state - The views' state
 */
function wireTabs(app: App, state: ViewsState): void {
    const list = document.querySelector<HTMLElement>('.view-tabs');
    list?.addEventListener('click', (event) => {
        const tab = event.target instanceof Element ? event.target.closest<HTMLButtonElement>('.view-tab') ?? undefined : undefined;
        const view = VIEWS.find(id => id === tab?.dataset['view']);
        if (view && !tab?.disabled) { choose(app, state, view); }
    });
    list?.addEventListener('keydown', (event) => {
        const next = stepView(enabledViews(), state.current, event);
        if (!next) { return; }
        event.preventDefault();
        choose(app, state, next);
        tabOf(next)?.focus();
    });
}

/**
 * Whether Escape is the shown view's to leave it with: not typed into a field or a menu, no modal open
 * @param event - The key press
 * @returns True when it is
 */
function isLeavingKey(event: KeyboardEvent): boolean {
    if (event.key !== 'Escape' || event.defaultPrevented || !isPlainKey(event)) { return false; }
    const target = event.target instanceof Element ? event.target : undefined;
    if (target?.closest('input, textarea, select, [contenteditable="true"], [role="listbox"], [role="menu"]')) { return false; }
    return document.querySelector('dialog:modal') === null;
}

/**
 * Turn a view off (the Route view when navigation ends): its tab goes, and if it shows, the view before comes back
 * @param app - The app's handlers
 * @param state - The views' state
 * @param view - The view
 */
function disableView(app: App, state: ViewsState, view: ViewId): void {
    if (state.current === view) { leave(app, state); }
    state.handlers.delete(view);
    const tab = tabOf(view);
    if (!tab) { return; }
    tab.disabled = true;
    if (isTransientView(view)) { tab.hidden = true; }
}

/**
 * Create the views: the trades show; the others enable their tabs as their code loads
 * @param app - The app's handlers
 * @returns The views
 */
export function createViews(app: App): Views {
    const state: ViewsState = { current: 'trades', handlers: new Map(), counters: new Map(), tradesScroll: 0, pending: undefined };
    state.counters.set('trades', trades => trades.length);
    document.documentElement.dataset['view'] = 'trades';
    wireTabs(app, state);
    globalThis.addEventListener('popstate', () => { follow(app, state); });
    globalThis.addEventListener('hashchange', () => { follow(app, state); });
    // Escape leaves the Map and Route views, like their ✕ and Back
    document.addEventListener('keydown', (event) => {
        if (state.handlers.get(state.current)?.leavesOnEscape === true && isLeavingKey(event)) {
            event.preventDefault();
            leave(app, state);
        }
    });
    return {
        enable: (view, handler) => {
            state.handlers.set(view, handler);
            const tab = tabOf(view);
            if (tab) { tab.disabled = false; tab.hidden = false; }
            follow(app, state);
        },
        disable: (view) => { disableView(app, state, view); },
        setCounter: (view, count) => {
            state.counters.set(view, count);
            updateCounts(app, state);
        },
        show: (view, shop) => { choose(app, state, view, shop); },
        back: () => { leave(app, state); },
        fallBack: (view) => {
            if (state.current !== view) { return; }
            const { pathname, search } = globalThis.location;
            history.replaceState(history.state, '', `${pathname}${search}`);
            switchTo(app, state, 'trades');
        },
        current: () => state.current,
        searched: () => {
            // The trades paint first: the counts and the view shown follow when the page is idle, once per burst of typing
            cancelIdle(state.pending);
            state.pending = whenIdle(() => {
                state.pending = undefined;
                updateCounts(app, state);
                if (state.current !== 'trades') { state.handlers.get(state.current)?.searched?.(); }
            });
        },
    };
}

/**
 * Run work once the page is idle (and at the latest after a moment), so it never delays what a key press shows
 * @param work - The work
 * @returns Its handle, to cancel it
 */
function whenIdle(work: () => void): number {
    return 'requestIdleCallback' in globalThis ? requestIdleCallback(work, { timeout: VIEW_TIMING.IDLE_TIMEOUT_MS }) : Number(globalThis.setTimeout(work, VIEW_TIMING.IDLE_FALLBACK_MS));
}

/**
 * Cancel work {@link whenIdle} has not run yet
 * @param handle - Its handle, if any
 */
function cancelIdle(handle: number | undefined): void {
    if (handle === undefined) { return; }
    if ('cancelIdleCallback' in globalThis) { cancelIdleCallback(handle); } else { globalThis.clearTimeout(handle); }
}
