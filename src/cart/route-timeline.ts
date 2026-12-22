/**
 * Route timeline: one dialog row per stop (ADR-036), led by the button that
 * marks it collected, used by the cart dialog's route tab.
 *
 * @module cart/route-timeline
 */

import { html, nothing } from 'lit-html';

import { WORLDS } from '../constants/game.js';
import { isNether } from '../map/worlds.js';
import { extraIcon } from '../rendering/icons-extra.js';
import { renderTemplate } from '../rendering/render.js';
import { tradeLineTemplate } from '../rendering/trade-line-view.js';
import { toOverworldEquivalent } from '../routing/route-distance.js';
import type { RouteStop } from '../routing/route-stop.js';
import { navigationStore } from '../stores/index.js';
import { describeTradeLine } from '../trade-line.js';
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
 * The stop's leading action: marks a shop stop collected or not. A dot
 * while open (filled for the next stop during navigation), a check when collected.
 * @param stop - Route stop
 * @param status - Whether it is collected, next or still to come
 * @param onToggle - Marks a shop stop collected or not
 * @returns The button
 */
function createDot(stop: RouteStop, status: string, onToggle: () => void): HTMLButtonElement {
    const dot = document.createElement('button');
    dot.type = 'button';
    dot.className = 'icon-button dialog-row-lead timeline-dot';
    const completed = status === 'completed';
    dot.setAttribute('aria-label', completed ? 'Mark incomplete' : 'Mark complete');
    dot.title = completed ? 'Collected: mark it not collected' : 'Mark collected';
    renderTemplate(completed ? extraIcon('check') : html`<span class="timeline-mark"></span>`, dot);

    if (stop.type === 'shop') {
        dot.addEventListener('click', (event) => {
            event.stopPropagation();
            onToggle();
        });
    }
    return dot;
}

/**
 * Create the timeline stop factory
 * @param deps - What using a stop does
 * @returns Function that creates a stop's element
 */
export function createRouteTimeline(deps: RouteTimelineDeps): (stop: RouteStop, stopIndex: number, route: RouteStop[], forNavPanel?: boolean) => HTMLElement {
    /**
     * Create a timeline stop: a dialog row (ADR-036) of the collected toggle,
     * what to hand over and get there in all (give → get) over the shop, and
     * the coordinates in both worlds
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
        element.className = `dialog-row timeline-stop timeline-stop-${stop.type}${netherClass} timeline-status-${status}`;
        element.append(createDot(stop, status, () => { deps.toggleStopCompletion(stop, route); }));

        if (!stop.cartItem) { return element; }
        const item = stop.cartItem;
        const coords = getStopCoords(stop);
        const shopLabel = item.trade.shopName ?? item.trade.shopOwner;
        const showOnMap = (): void => {
            if (navigationStore.isActive) {
                deps.toggleStopCompletion(stop, route);
            } else {
                deps.showOnMap(stop, item.trade.y);
            }
        };

        renderTemplate(html`
            <button type="button" class="dialog-row-main timeline-content" @click=${showOnMap}>
                <span class="dialog-row-title stop-text trade-line">${tradeLineTemplate(describeTradeLine(item.trade, { times: item.quantity }))}</span>
                ${shopLabel ? html`<span class="dialog-row-meta stop-shop">${shopLabel}</span>` : nothing}
            </button>
            ${forNavPanel ? nothing : html`<span class="dialog-row-figures stop-coords">
                <span class="dialog-row-figure coord-ow" title="Overworld">${coords.overworld}</span>
                <span class="dialog-row-meta coord-nether" title="Nether">${coords.nether}</span>
            </span>`}
        `, element);
        return element;
    };
}