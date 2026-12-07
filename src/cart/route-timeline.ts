/**
 * Route timeline: one compact line per stop with a dot that marks it
 * collected, used by the cart dialog's route tab and the navigation panel.
 *
 * @module cart/route-timeline
 */

import { html, nothing, render } from 'lit-html';

import { WORLDS } from '../constants.js';
import { formatQuantity, getResultTitle } from '../formatting.js';
import { isNether } from '../map/worlds.js';
import { toOverworldEquivalent } from '../routing/route-optimizer.js';
import { navigationStore } from '../stores/index.js';
import type { RouteStop } from '../types.js';
import { getStopStatus } from './cart-route.js';

/** What a timeline stop does when used */
export interface RouteTimelineDeps {
    /** Mark a shop stop collected, or not collected */
    readonly toggleStopCompletion: (stop: RouteStop, route: RouteStop[]) => void;
    /** Show a stop's shop on the map (outside navigation) */
    readonly showOnMap: (stop: RouteStop, y: number) => void;
}

/**
 * A stop's coordinates in both worlds
 * @param stop - Route stop
 * @returns Overworld and nether "x, z" text
 */
function getStopCoords(stop: RouteStop): { overworld: string; nether: string } {
    const overworld = toOverworldEquivalent(stop.x, stop.z, stop.world);
    const nether = isNether(stop.world)
        ? `${stop.x}, ${stop.z}`
        : `${Math.round(stop.x / WORLDS.NETHER_RATIO)}, ${Math.round(stop.z / WORLDS.NETHER_RATIO)}`;
    return { overworld: `${overworld.x}, ${overworld.z}`, nether };
}

/**
 * The dot and line column of a stop
 * @param stop - Route stop
 * @param status - Whether it is collected, next or still to come
 * @param onToggle - Marks a shop stop collected or not
 * @returns The connector element
 */
function createConnector(stop: RouteStop, status: string, onToggle: () => void): HTMLElement {
    const connector = document.createElement('div');
    connector.className = 'timeline-connector';

    const dot = document.createElement('button');
    dot.className = 'timeline-dot';
    dot.setAttribute('aria-label', status === 'completed' ? 'Mark incomplete' : 'Mark complete');
    dot.textContent = status === 'completed' ? '✓' : '';

    if (stop.type === 'shop') {
        dot.addEventListener('click', (event) => {
            event.stopPropagation();
            onToggle();
        });
    }

    const line = document.createElement('div');
    line.className = 'timeline-line';
    connector.append(dot, line);
    return connector;
}

/**
 * Create the timeline stop factory
 * @param deps - What using a stop does
 * @returns Function that creates a stop's element
 */
export function createRouteTimeline(deps: RouteTimelineDeps): (stop: RouteStop, stopIndex: number, route: RouteStop[], forNavPanel?: boolean) => HTMLElement {
    /**
     * Create a timeline stop element – compact single-line style.
     *
     * @param stop - Route stop data (shop or portal)
     * @param stopIndex - Index of this stop in the route array
     * @param route - Full route array for status calculation
     * @param forNavPanel If true, hide coordinates (shown on map instead)
     * @returns Fully rendered HTMLElement for the timeline stop
     */
    return (stop: RouteStop, stopIndex: number, route: RouteStop[], forNavPanel = false): HTMLElement => {
        const status = getStopStatus(stop, stopIndex);

        const element = document.createElement('div');
        const netherClass = isNether(stop.world) ? ' timeline-stop-nether' : '';
        element.className = `timeline-stop timeline-stop-${stop.type}${netherClass} timeline-status-${status}`;
        element.append(createConnector(stop, status, () => { deps.toggleStopCompletion(stop, route); }));

        if (!stop.cartItem) { return element; }
        const item = stop.cartItem;
        const coords = getStopCoords(stop);

        const content = document.createElement('div');
        content.className = 'timeline-content';
        // Shop name trails the item so narrow screens cut it first
        const shopLabel = item.trade.shopName ?? item.trade.shopOwner;
        const shopText = shopLabel ? html`<span class="stop-shop"> · ${shopLabel}</span>` : nothing;
        const stopText = html`<span class="stop-text">${formatQuantity(item.quantity, getResultTitle(item.trade))}${shopText}</span>`;
        render(forNavPanel
            ? stopText
            : html`${stopText}<span class="coord-ow">${coords.overworld}</span><span class="coord-nether">${coords.nether}</span>`, content);

        content.classList.add('clickable');
        content.addEventListener('click', () => {
            if (navigationStore.isActive) {
                deps.toggleStopCompletion(stop, route);
            } else {
                deps.showOnMap(stop, item.trade.y);
            }
        });

        element.append(content);
        return element;
    };
}
