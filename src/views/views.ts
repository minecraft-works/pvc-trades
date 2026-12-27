/**
 * The views over one search (ADR-058): the trades, their shops on a map,
 * the map art and the collectables, each a tab under the search fields, and
 * the route while navigating. The
 * search stays; a view only shows its results another way. Pure: which view
 * an address names, the address of a view, the tab a key moves to, and what
 * the Map tab counts. The galleries' filter is in gallery-filter.ts (lazy
 * code only).
 *
 * @module views/views
 */

/** The views, in the tabs' order: the trades and the galleries, then the maps */
export const VIEWS = ['trades', 'map-art', 'collectables', 'map', 'route'] as const;

/** A view */
export type ViewId = (typeof VIEWS)[number];

/**
 * Whether a view exists only while something runs: the Route view, while
 * navigating. An address naming one that is off shows the trades instead of
 * waiting for its tab
 * @param view - The view
 * @returns True for the Route view
 */
export function isTransientView(view: ViewId): boolean {
    return view === 'route';
}

/**
 * The view an address's fragment names
 * @param hash - `location.hash`, e.g. "#map-art"
 * @returns The view: the trades for none, undefined for a fragment that names no view (a cart link, a pairing code)
 */
export function parseViewHash(hash: string): ViewId | undefined {
    if (hash === '' || hash === '#') { return 'trades'; }
    const id = hash.slice(1);
    return VIEWS.find(view => view === id && view !== 'trades');
}

/**
 * A view's fragment
 * @param view - The view
 * @returns e.g. "#map-art"; empty for the trades
 */
export function viewHash(view: ViewId): string {
    return view === 'trades' ? '' : `#${view}`;
}

/**
 * The history entry of a view chosen in the page: the view the entry before
 * shows, the shop the Map view shows selected, and how many entries this
 * visit of the view has made (a shop picked on the map is one more), so its ✕
 * goes back past all of them
 */
export interface ViewEntryState {
    readonly viewBack: ViewId;
    readonly shop?: ShopPlace | undefined;
    readonly steps?: number | undefined;
}

/**
 * Whether a value is a shop's place
 * @param value - The value
 * @returns True for numbers x, y, z and a world name
 */
export function isShopPlace(value: unknown): value is ShopPlace {
    if (typeof value !== 'object' || value === null) { return false; }
    const place: Partial<Record<keyof ShopPlace, unknown>> = value;
    return typeof place.x === 'number' && typeof place.y === 'number' && typeof place.z === 'number' && typeof place.world === 'string'
        && (place.tradeKey === undefined || typeof place.tradeKey === 'string');
}

/**
 * How many entries a view's visit made, as an entry says
 * @param value - The entry's `steps`: a whole number from one
 * @returns It, or undefined
 */
function readSteps(value: unknown): number | undefined {
    return typeof value === 'number' && Number.isInteger(value) && value > 0 ? value : undefined;
}

/**
 * A history entry the page made by choosing a view. The page writes these
 * entries itself (`history.state`), so a small check does instead of a schema,
 * which would bring the validation library into the first load
 * @param state - `history.state`
 * @returns It, or undefined for an entry the page didn't make that way (the page's first, a search's)
 */
export function readViewEntry(state: unknown): ViewEntryState | undefined {
    if (typeof state !== 'object' || state === null || !('viewBack' in state)) { return undefined; }
    const viewBack = VIEWS.find(view => view === state.viewBack);
    if (!viewBack) { return undefined; }
    const steps = 'steps' in state ? readSteps(state.steps) : undefined;
    const shop = 'shop' in state ? state.shop : undefined;
    if (shop !== undefined && !isShopPlace(shop)) { return undefined; }
    return { viewBack, ...(shop !== undefined && { shop }), ...(steps !== undefined && { steps }) };
}

/** How far a key moves along the tabs */
const TAB_STEPS: Readonly<Record<string, number | undefined>> = { ArrowLeft: -1, ArrowRight: 1 };

/** A key press, as a KeyboardEvent has it */
export interface KeyPress {
    readonly key: string;
    readonly altKey: boolean;
    readonly ctrlKey: boolean;
    readonly metaKey: boolean;
    readonly shiftKey: boolean;
}

/**
 * Whether a key was pressed alone: with Alt, Ctrl, Shift or ⌘ it belongs to
 * the browser (Alt+← is Back) or the system, never to a control's arrows
 * @param press - The key press
 * @returns True without a modifier
 */
export function isPlainKey(press: KeyPress): boolean {
    return !press.altKey && !press.ctrlKey && !press.metaKey && !press.shiftKey;
}

/**
 * The tab a key moves to among those that can be chosen: the arrows step,
 * round from the ends; Home and End jump to the ends. A key with a modifier
 * is left to the browser
 * @param enabled - The views whose tabs can be chosen, in the tabs' order
 * @param current - The view shown
 * @param press - The key pressed
 * @returns The view, or undefined for another key or no tab to choose
 */
export function stepView(enabled: readonly ViewId[], current: ViewId, press: KeyPress): ViewId | undefined {
    if (!isPlainKey(press)) { return undefined; }
    const { key } = press;
    if (key === 'Home') { return enabled[0]; }
    if (key === 'End') { return enabled.at(-1); }
    const step = TAB_STEPS[key];
    if (step === undefined || enabled.length === 0) { return undefined; }
    const index = enabled.indexOf(current);
    // From a tab that can't be chosen, Right goes to the first and Left to the last
    const outside = step > 0 ? -1 : 0;
    const from = index === -1 ? outside : index;
    return enabled[(from + step + enabled.length) % enabled.length];
}

/**
 * How a move along the tabs with the keys is kept in history. A run of key
 * moves is one step, as typing a search is: the first makes an entry, the
 * next ones take its place, and one that comes back to where the run
 * started goes Back to it, so Back after the run returns there
 * @param inRun - The keys moved along the tabs last, the focus still on them
 * @param entry - The history entry shown (`readViewEntry`)
 * @param next - The view the key moves to
 * @returns A new entry, the entry shown replaced, or Back
 */
export function tabKeyStep(inRun: boolean, entry: ViewEntryState | undefined, next: ViewId): 'push' | 'replace' | 'back' {
    if (!inRun || entry === undefined || (entry.steps ?? 1) !== 1) { return 'push'; }
    return next === entry.viewBack ? 'back' : 'replace';
}

/**
 * How many shops trades are in: what the Map tab counts
 * @param trades - The search's trades
 * @returns Distinct shop positions
 */
export function countShops(trades: readonly ShopPlace[]): number {
    return new Set(trades.map(({ world, x, y, z }) => `${world} ${String(x)} ${String(y)} ${String(z)}`)).size;
}

/**
 * Which shops trades are in, as one text: the Map view draws again only when it changes
 * @param trades - The search's trades
 * @returns The shops' positions, sorted, as text
 */
export function shopSetKey(trades: readonly ShopPlace[]): string {
    return [...new Set(trades.map(({ world, x, y, z }) => `${world} ${String(x)} ${String(y)} ${String(z)}`))].toSorted((a, b) => a.localeCompare(b)).join('|');
}

/** Where a trade's shop is */
export interface ShopPlace {
    readonly x: number;
    readonly y: number;
    readonly z: number;
    readonly world: string;
    /** Clicked trade row's key, so the Map view shows its item instead of the blue shop pin */
    readonly tradeKey?: string | undefined;
}
