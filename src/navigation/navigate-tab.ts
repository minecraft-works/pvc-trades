/**
 * Navigate tab of the cart dialog: the route as a timeline of stops, its
 * total distance, its copy buttons (enabled while a stop is open), and the
 * button that starts navigation or, while it runs, stops it.
 *
 * @module navigation/navigate-tab
 */

import { html, nothing, type TemplateResult } from 'lit-html';

import { WORLDS } from '../constants/game.js';
import { CSS_CLASSES } from '../constants/selectors.js';
import { renderTemplate } from '../rendering/render.js';
import { calculateTotalRouteDistance } from '../routing/navigation-helpers.js';
import type { RouteStop } from '../routing/route-stop.js';
import type { RouteMode } from '../stores/route-plan-store.js';

/** Dependencies of {@link createNavigateTabRenderer} */
export interface NavigateTabDeps {
    /** Whether navigation runs: the tab's button then ends it */
    navigationStore: { readonly isActive: boolean };
    computeRoute: (origin?: { x: number; z: number; world: string }, excludeCompleted?: boolean) => RouteStop[];
    syncNavProgressWithCart: (route: RouteStop[]) => void;
    createTimelineStop: (stop: RouteStop, index: number, route: RouteStop[], previous: RouteStop | undefined, forNavPanel?: boolean) => TemplateResult;
    /** The route's stops not yet complete: without any, the route cannot be copied */
    getRemainingStops: (route: readonly RouteStop[]) => readonly RouteStop[];
    /** How many stops at the start of the route keep a set order (a flip or trade chain) */
    countOrderedStops: () => number;
    /** Sort the whole route by distance again */
    clearRouteOrder: () => void;
    /** The route's mode (ADR-050) */
    routeMode: () => RouteMode;
    /** Choose the mode: static keeps the order shown now */
    setRouteMode: (mode: RouteMode) => void;
    /** Plan a static route again: the shortest order now, kept */
    replanRoute: () => void;
}

/** The modes as the Route tab offers them */
const MODES: readonly { readonly mode: RouteMode; readonly label: string; readonly title: string; readonly hint: string }[] = [
    { mode: 'dynamic', label: 'Dynamic', title: 'Planned again from where you are as you move: always the shortest', hint: 'Shortest from where you are' },
    { mode: 'static', label: 'Static', title: 'Keeps its order (a chain\u2019s, or as it is now); collected stops are skipped', hint: 'Keeps its order' },
];

/**
 * The mode switch: dynamic or static, the game mod follows the same
 * @param element - Its element
 * @param deps - The mode and how to change it
 * @param hasRoute - Whether the cart has stops
 */
function renderMode(element: HTMLElement, deps: Pick<NavigateTabDeps, 'routeMode' | 'setRouteMode' | 'replanRoute'>, hasRoute: boolean): void {
    element.hidden = !hasRoute;
    if (!hasRoute) {
        renderTemplate(nothing, element);
        return;
    }
    const current = deps.routeMode();
    const onKey = (event: KeyboardEvent): void => {
        if (event.key !== 'ArrowLeft' && event.key !== 'ArrowRight') { return; }
        event.preventDefault();
        deps.setRouteMode(current === 'dynamic' ? 'static' : 'dynamic');
        element.querySelector<HTMLElement>('[aria-checked="true"]')?.focus();
    };
    renderTemplate(html`
        <div class="dialog-segmented" role="radiogroup" aria-label="Route order" @keydown=${onKey}>
            ${MODES.map(({ mode, label, title }) => html`<button type="button" role="radio" class="dialog-segment" title=${title}
                aria-checked=${mode === current ? 'true' : 'false'} tabindex=${mode === current ? '0' : '-1'}
                @click=${() => { deps.setRouteMode(mode); }}>${label}</button>`)}
        </div>
        <span class="route-mode-hint">${MODES.find(({ mode }) => mode === current)?.hint ?? ''}</span>
        ${current === 'static'
            ? html`<button type="button" class="dialog-button route-replan" title="Plan the shortest order now and keep it" @click=${deps.replanRoute}>Re-plan</button>`
            : nothing}
    `, element);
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
        renderTemplate(nothing, element);
        return;
    }
    const stops = ordered === 1 ? 'Stop 1 comes' : `Stops 1\u2013${ordered} come`;
    renderTemplate(html`<span>${stops} first, in trade order.</span>
        <button type="button" class="dialog-button route-order-clear" title="Sort every stop by distance instead" @click=${clear}>Shortest route</button>`, element);
}

/**
 * Show the route's total distance, in the overworld and through the nether
 * @param element - Distance element
 * @param route - Route stops
 */
function renderDistance(element: HTMLElement, route: RouteStop[]): void {
    if (route.length === 0) {
        renderTemplate(nothing, element);
        return;
    }
    const totalDistance = calculateTotalRouteDistance(route);
    const netherDistance = Math.round(totalDistance / WORLDS.NETHER_RATIO);
    renderTemplate(html`<span class="dist-label">Distance:</span><span class="dist-ow">${Math.round(totalDistance).toLocaleString()}</span><span class="dist-nether">${netherDistance.toLocaleString()}</span>`, element);
}

/**
 * Create the renderer of the navigate tab. Its parts are drawn with lit's
 * renderTemplate() (lit's diff, rendering/render.ts) into elements only it fills: a redraw (a stop collected, the mode
 * chosen, a synced change) updates them in place, so the focus stays.
 * @param deps - Whether navigation runs, route computation and timeline rendering
 * @returns Function that renders the tab
 */
export function createNavigateTabRenderer(deps: NavigateTabDeps): () => void {
    function renderTimeline(container: HTMLElement, route: RouteStop[]): void {
        if (route.length === 0) {
            renderTemplate(html`<p class="${CSS_CLASSES.CART_EMPTY}">Add items to cart to see route</p>`, container);
            return;
        }
        deps.syncNavProgressWithCart(route);
        renderTemplate(html`${route.map((stop, index) => deps.createTimelineStop(stop, index, route, route[index - 1]))}`, container);
        container.classList.toggle('navigating', deps.navigationStore.isActive);
    }

    return () => {
        const route = deps.computeRoute();
        const navTimeline = document.querySelector('#nav-timeline');
        const navDistance = document.querySelector('#nav-distance');
        const orderNote = document.querySelector('#route-order');
        const modeSwitch = document.querySelector('#route-mode');
        const navigate = document.querySelector('#start-navigation');
        if (navTimeline instanceof HTMLElement) { renderTimeline(navTimeline, route); }
        if (navDistance instanceof HTMLElement) { renderDistance(navDistance, route); }
        if (modeSwitch instanceof HTMLElement) { renderMode(modeSwitch, deps, route.length > 0); }
        // The button starts navigation, or ends the one running (as End route does)
        if (navigate) { navigate.textContent = deps.navigationStore.isActive ? 'Stop Navigation' : 'Start Navigation'; }
        // A static route keeps its own order: the chain's note only explains a dynamic one
        const ordered = route.length > 0 && deps.routeMode() === 'dynamic' ? deps.countOrderedStops() : 0;
        if (orderNote instanceof HTMLElement) { renderOrderNote(orderNote, ordered, deps.clearRouteOrder); }
        const nothingToCopy = deps.getRemainingStops(route).length === 0;
        for (const button of document.querySelectorAll<HTMLButtonElement>('[data-copy-route]')) {
            button.disabled = nothingToCopy;
        }
    };
}
