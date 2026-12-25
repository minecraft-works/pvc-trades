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
import { giveFocusBack } from '../rendering/focus-back.js';
import { isScopeActive } from '../search/scope.js';
import { searchScopeStore } from '../stores/index.js';
import type { Trade } from '../types.js';
import { isPlainKey, isTransientView, parseViewHash, readViewEntry, stepView, tabKeyStep, type ViewEntryState, viewHash, type ViewId, VIEWS } from '../views/views.js';
import type { App, ViewHandler, Views } from './app.js';
import { getInputValue, SEARCH_GIVE_ID, SEARCH_WANT_ID } from './dom.js';
import { createScrollMemory } from './scroll-memory.js';

/** What the views share */
interface ViewsState {
    /** The view shown */
    current: ViewId;
    readonly handlers: Map<ViewId, ViewHandler>;
    readonly counters: Map<ViewId, (trades: readonly Trade[]) => number | undefined>;
    /** Where each view was scrolled to when another showed: it comes back there, as it was left */
    readonly scrolls: Map<ViewId, number>;
    /** What had the focus in each view when another showed: Back gives it back */
    readonly focused: Map<ViewId, HTMLElement>;
    /** The counts and the view's redraw waiting for an idle moment after a search */
    pending: number | undefined;
    /** The keys moved along the tabs last, the focus still on them: the next key move takes the run's entry (`tabKeyStep`) */
    keyRun: boolean;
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
 * Show a view in place of the one shown: each comes back as it was left, where it was scrolled to
 * @param app - The app's handlers
 * @param state - The views' state
 * @param view - The view to show
 * @param shop - The shop the Map view opens on (a row's)
 */
function switchTo(app: App, state: ViewsState, view: ViewId, shop?: ShopPosition): void {
    const previous = state.current;
    if (view === previous) { return; }
    const main = document.querySelector('main');
    state.scrolls.set(previous, globalThis.scrollY);
    if (document.activeElement instanceof HTMLElement) { state.focused.set(previous, document.activeElement); }
    state.handlers.get(previous)?.hide();
    state.current = view;
    markTabs(view);
    document.documentElement.dataset['view'] = view;
    if (view === 'trades') {
        if (main) { main.hidden = false; }
        app.renderer.refreshRows();
        globalThis.scrollTo(0, state.scrolls.get('trades') ?? 0);
        return;
    }
    if (main) { main.hidden = true; }
    globalThis.scrollTo(0, 0);
    // Where the view starts under the search (the header and its margin): the Map view fits the window below it
    const header = document.querySelector('body > header');
    if (header) {
        const bottom = header.getBoundingClientRect().bottom;
        document.documentElement.style.setProperty('--view-top', `${String(Math.round(bottom + Number.parseFloat(getComputedStyle(header).marginBottom)))}px`);
    }
    state.handlers.get(view)?.show(shop);
    // A gallery shows as it was left; whether the search changed anything in it is checked when the page is idle
    globalThis.scrollTo(0, state.scrolls.get(view) ?? 0);
    refreshWhenIdle(app, state);
}

/**
 * Give the focus back to what had it in a view, when Back or Forward returns to it, without scrolling
 * @param state - The views' state
 * @param view - The view shown
 */
function restoreFocus(state: ViewsState, view: ViewId): void {
    const element = state.focused.get(view);
    if (element?.isConnected && element.checkVisibility()) { giveFocusBack(element, { preventScroll: true }); }
}

/**
 * Show the view the address names, once its tab can be chosen; the trades for an address naming none
 * @param app - The app's handlers
 * @param state - The views' state
 */
function follow(app: App, state: ViewsState): void {
    state.keyRun = false;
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
    const before = state.current;
    const shop = readViewEntry(history.state)?.shop;
    if (named === before) {
        // Back or Forward within a view: the Map view's map as the entry left it
        state.handlers.get(named)?.restore?.(history.state);
        return;
    }
    switchTo(app, state, named, shop);
    if (state.current !== before) { restoreFocus(state, named); }
}

/**
 * Show a view and give it a history entry, which knows the view before (for the view's ✕)
 * @param app - The app's handlers
 * @param state - The views' state
 * @param view - The view
 * @param shop - The shop the Map view opens on (a row's)
 */
function choose(app: App, state: ViewsState, view: ViewId, shop?: ShopPosition): void {
    state.keyRun = false;
    if (view === state.current) { return; }
    const { pathname, search } = globalThis.location;
    const entry: ViewEntryState = shop ? { viewBack: state.current, steps: 1, shop } : { viewBack: state.current, steps: 1 };
    history.pushState(entry, '', `${pathname}${search}${viewHash(view)}`);
    // A view whose code isn't in yet shows (on the entry's shop) when it enables its tab
    if (view !== 'trades' && !state.handlers.has(view)) { return; }
    switchTo(app, state, view, shop);
}

/**
 * Show the view a key moved to along the tabs, as one step with the moves before it (`tabKeyStep`)
 * @param app - The app's handlers
 * @param state - The views' state
 * @param view - The view
 */
function chooseByKey(app: App, state: ViewsState, view: ViewId): void {
    const entry = readViewEntry(history.state);
    const how = tabKeyStep(state.keyRun, entry, view);
    if (how === 'push') {
        choose(app, state, view);
        state.keyRun = true;
    } else if (how === 'back') {
        // Back where the run started: Back to it, which shows it
        state.keyRun = false;
        history.back();
    } else {
        const { pathname, search } = globalThis.location;
        history.replaceState({ viewBack: entry?.viewBack ?? 'trades', steps: 1 }, '', `${pathname}${search}${viewHash(view)}`);
        if (view === 'trades' || state.handlers.has(view)) { switchTo(app, state, view); }
    }
}

/**
 * Leave the view shown: Back, when the entry before is the view this page came from; else to the trades
 * @param app - The app's handlers
 * @param state - The views' state
 */
function leave(app: App, state: ViewsState): void {
    if (state.current === 'trades') { return; }
    const entry = readViewEntry(history.state);
    if (entry === undefined) {
        choose(app, state, 'trades');
    } else {
        // Past the shops picked on the map too
        history.go(-(entry.steps ?? 1));
    }
}

/**
 * A step on the shown view's map (a shop picked, the shop put away): one more
 * history entry of this visit with what it shows, so Back returns to the one before
 * @param shown - What the map shows after the step: the selected shop, the spread group
 */
function step(shown: object): void {
    const entry = readViewEntry(history.state);
    history.pushState({ ...shown, viewBack: entry?.viewBack ?? 'trades', steps: (entry?.steps ?? 0) + 1 }, '', globalThis.location.href);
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
        chooseByKey(app, state, next);
        tabOf(next)?.focus();
    });
    // The focus left the tabs: the run of key moves ended, the next is a step of its own
    list?.addEventListener('focusout', (event) => {
        if (!(event.relatedTarget instanceof Node && list.contains(event.relatedTarget))) { state.keyRun = false; }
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
    const state: ViewsState = { current: 'trades', handlers: new Map(), counters: new Map(), scrolls: new Map(), focused: new Map(), pending: undefined, keyRun: false };
    state.counters.set('trades', trades => trades.length);
    document.documentElement.dataset['view'] = 'trades';
    wireTabs(app, state);
    // The page owns the scroll places of its history entries; created before anything pushes one
    const memory = createScrollMemory();
    // After the other Back listeners: the search is the entry's again (url-sync.ts) when the view shows, so the Map view finds
    // its map as it was; then the entry's scroll place is put back
    globalThis.addEventListener('popstate', () => {
        setTimeout(() => {
            follow(app, state);
            memory.restore();
        }, 0);
    });
    globalThis.addEventListener('hashchange', () => { follow(app, state); });
    // Escape leaves the Map and Route views, like Back and their tabs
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
        step: (shown) => { step(shown); },
        note: (patch) => {
            const current: unknown = history.state;
            history.replaceState({ ...(typeof current === 'object' && current !== null && current), ...patch }, '', globalThis.location.href);
        },
        back: () => { leave(app, state); },
        fallBack: (view) => {
            if (state.current !== view) { return; }
            const entry = readViewEntry(history.state);
            if (entry) {
                // The step that chose it is undone (no entry left behind that shows nothing new): the view before shows
                history.go(-(entry.steps ?? 1));
                return;
            }
            // An address that named it (a reload, a link): the trades, in the same entry
            const { pathname, search } = globalThis.location;
            history.replaceState(history.state, '', `${pathname}${search}`);
            switchTo(app, state, 'trades');
        },
        current: () => state.current,
        layer: view => state.handlers.get(view)?.mapLayer,
        searched: () => { refreshWhenIdle(app, state); },
    };
}

/**
 * Update the counts and the view shown when the page is idle, once per burst of typing: the trades paint first
 * @param app - The app's handlers
 * @param state - The views' state
 */
function refreshWhenIdle(app: App, state: ViewsState): void {
    cancelIdle(state.pending);
    state.pending = whenIdle(() => {
        state.pending = undefined;
        updateCounts(app, state);
        if (state.current !== 'trades') { state.handlers.get(state.current)?.searched?.(); }
    });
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
