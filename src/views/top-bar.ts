/**
 * When the top bar shows (ADR-058): the search with its tabs, and
 * a gallery's own bar under it, scroll away as the page goes down and come
 * back at once when it goes up a little. Pure: the scroll steps in, whether
 * the bar shows out (drawn by rendering/top-bar-view.ts).
 *
 * @module views/top-bar
 */

/** How far a scroll must go one way before the bar follows: not on a finger's jitter */
export const TOP_BAR_STEP_PX = 8;

/** Where the bar stands */
export interface TopBarState {
    /** How far the page went the same way since it last turned, in pixels: up is negative */
    readonly travel: number;
    /** Whether the bar shows at the window's top */
    readonly shown: boolean;
}

/**
 * The bar after the page scrolled: it shows once the page went up a few
 * pixels the same way, and tucks away once it went down as far. A scroll
 * the page made itself as it changed size (the browser keeping the reader's
 * place as photos grow, a page grown shorter) is not the reader's: it
 * neither tucks the bar nor brings it back, and the count starts again
 * @param state - Where it stood
 * @param delta - How far the page scrolled, in pixels: up is negative
 * @param resized - Whether the page changed height since the last scroll
 * @returns Where it stands
 *
 * @example
 * followScroll({ travel: 0, shown: false }, -10); // { travel: -10, shown: true }
 * followScroll({ travel: 0, shown: true }, 1600, true); // { travel: 0, shown: true }
 */
export function followScroll(state: TopBarState, delta: number, resized = false): TopBarState {
    if (resized) { return { travel: 0, shown: state.shown }; }
    const travel = Math.sign(delta) === Math.sign(state.travel) ? state.travel + delta : delta;
    if (travel <= -TOP_BAR_STEP_PX) { return { travel, shown: true }; }
    if (travel >= TOP_BAR_STEP_PX) { return { travel, shown: false }; }
    return { travel, shown: state.shown };
}
