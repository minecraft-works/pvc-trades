/**
 * Navigate tab of the cart dialog: the route as a timeline of stops, its
 * total distance, and its copy buttons, enabled while a stop is open.
 *
 * @module navigation/navigate-tab
 */

import { html } from 'lit-html';

import { CSS_CLASSES, WORLDS } from '../constants.js';
import { replaceContent } from '../rendering/render.js';
import { calculateTotalRouteDistance } from '../routing/navigation-helpers.js';
import type { RouteStop } from '../types.js';
import type { NavState } from './nav-state.js';

/** Dependencies of {@link createNavigateTabRenderer} */
export interface NavigateTabDeps {
    computeRoute: (origin?: { x: number; z: number; world: string }, excludeCompleted?: boolean) => RouteStop[];
    syncNavProgressWithCart: (route: RouteStop[]) => void;
    createTimelineStop: (stop: RouteStop, index: number, route: RouteStop[], previous: RouteStop | undefined, forNavPanel?: boolean) => HTMLElement;
    /** The route's stops not yet complete: without any, the route cannot be copied */
    getRemainingStops: (route: readonly RouteStop[]) => readonly RouteStop[];
    /** How many stops at the start of the route keep a set order (a flip or trade chain) */
    countOrderedStops: () => number;
    /** Sort the whole route by distance again */
    clearRouteOrder: () => void;
}

/**
 * Say which stops keep their order, with a button to sort them all by distance
 * @param element - Note element
 * @param ordered - Stops in a set order at the start of the route
 * @param clear - Sorts the whole route by distance
 */
function renderOrderNote(element: HTMLElement, ordered: number, clear: () => void): void {
    element.hidden = ordered === 0;
    if (ordered === 0) {
        element.replaceChildren();
        return;
    }
    const stops = ordered === 1 ? 'Stop 1 comes' : `Stops 1\u2013${ordered} come`;
    replaceContent(element, html`<span>${stops} first, in trade order.</span>
        <button type="button" class="dialog-button route-order-clear" title="Sort every stop by distance instead" @click=${clear}>Shortest route</button>`);
}

/**
 * Show the route's total distance, in the overworld and through the nether
 * @param element - Distance element
 * @param route - Route stops
 */
function renderDistance(element: Element, route: RouteStop[]): void {
    if (route.length === 0) {
        element.textContent = '';
        return;
    }
    const totalDistance = calculateTotalRouteDistance(route);
    const netherDistance = Math.round(totalDistance / WORLDS.NETHER_RATIO);
    replaceContent(element, html`<span class="dist-label">Distance:</span><span class="dist-ow">${Math.round(totalDistance).toLocaleString()}</span><span class="dist-nether">${netherDistance.toLocaleString()}</span>`);
}

/**
 * Create the renderer of the navigate tab.
 * @param state - Shared navigation state (whether navigation polls)
 * @param deps - Route computation and timeline rendering
 * @returns Function that renders the tab
 */
export function createNavigateTabRenderer(state: NavState, deps: NavigateTabDeps): () => void {
    function renderTimeline(container: HTMLElement, route: RouteStop[]): void {
        container.replaceChildren();
        if (route.length === 0) {
            replaceContent(container, html`<p class="${CSS_CLASSES.CART_EMPTY}">Add items to cart to see route</p>`);
            return;
        }
        deps.syncNavProgressWithCart(route);
        let previousStop: RouteStop | undefined;
        for (const [index, stop] of route.entries()) {
            container.append(deps.createTimelineStop(stop, index, route, previousStop));
            previousStop = stop;
        }
        container.classList.toggle('navigating', state.stopPlayerFeed !== undefined);
    }

    return () => {
        const route = deps.computeRoute();
        const navTimeline = document.querySelector('#nav-timeline');
        const navDistance = document.querySelector('#nav-distance');
        const orderNote = document.querySelector('#route-order');
        if (navTimeline instanceof HTMLElement) { renderTimeline(navTimeline, route); }
        if (navDistance) { renderDistance(navDistance, route); }
        if (orderNote instanceof HTMLElement) { renderOrderNote(orderNote, route.length > 0 ? deps.countOrderedStops() : 0, deps.clearRouteOrder); }
        const nothingToCopy = deps.getRemainingStops(route).length === 0;
        for (const button of document.querySelectorAll<HTMLButtonElement>('[data-copy-route]')) {
            button.disabled = nothingToCopy;
        }
    };
}
