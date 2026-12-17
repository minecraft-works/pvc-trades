/**
 * The view tabs under the search fields (ADR-058): Trades, Map, Map Art and
 * Collectables show the same search's results each its own way, in place of
 * the trade table; the search, its pills and the header's tools stay. The
 * address names the view (`#map-art`, none for the trades): a tab click is a
 * history entry, so Back goes to the view before. The other views load on
 * demand and enable their tab with what shows and hides them; until then the
 * tab is disabled and an address naming it waits. Each tab counts what the
 * search has there while it narrows (text or a pill).
 *
 * @module app/views-setup
 */

import { VIEW_TIMING } from '../constants/thresholds.js';
import { isScopeActive } from '../search/scope.js';
import { searchScopeStore } from '../stores/index.js';
import type { Trade } from '../types.js';
import { parseViewHash, stepView, viewHash,type ViewId, VIEWS } from '../views/views.js';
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
 */
function switchTo(app: App, state: ViewsState, view: ViewId): void {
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
    // Where the view starts under the search: the Map view fits the window below it
    const top = document.querySelector('body > header')?.getBoundingClientRect().bottom;
    if (top !== undefined) { document.documentElement.style.setProperty('--view-top', `${String(Math.round(top))}px`); }
    state.handlers.get(view)?.show();
}

/**
 * Show the view the address names, once its tab can be chosen; the trades for an address naming none
 * @param app - The app's handlers
 * @param state - The views' state
 */
function follow(app: App, state: ViewsState): void {
    const named = parseViewHash(globalThis.location.hash) ?? 'trades';
    // A view whose code isn't in yet shows when it enables its tab
    if (named !== 'trades' && !state.handlers.has(named)) { return; }
    switchTo(app, state, named);
}

/**
 * Show a view and give it a history entry
 * @param app - The app's handlers
 * @param state - The views' state
 * @param view - The view
 */
function choose(app: App, state: ViewsState, view: ViewId): void {
    if (view === state.current) { return; }
    const { pathname, search } = globalThis.location;
    history.pushState(history.state, '', `${pathname}${search}${viewHash(view)}`);
    switchTo(app, state, view);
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
    return {
        enable: (view, handler) => {
            state.handlers.set(view, handler);
            const tab = tabOf(view);
            if (tab) { tab.disabled = false; }
            follow(app, state);
        },
        setCounter: (view, count) => {
            state.counters.set(view, count);
            updateCounts(app, state);
        },
        show: (view) => { choose(app, state, view); },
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
