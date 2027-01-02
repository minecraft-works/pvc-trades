/**
 * Route timeline: one dialog row per stop (ADR-036), led by the button that
 * marks it collected, used by the cart dialog's route tab.
 *
 * @module cart/route-timeline
 */

import { html, nothing, type TemplateResult } from 'lit-html';

import { WORLDS } from '../constants/game.js';
import { isNether } from '../map/worlds.js';
import { extraIcon } from '../rendering/icons-extra.js';
import { tradeLineTemplate } from '../rendering/trade-line-view.js';
import { toOverworldEquivalent } from '../routing/route-distance.js';
import type { RouteStop } from '../routing/route-stop.js';
import { navigationStore } from '../stores/index.js';
import { describeTradeLine } from '../trade-line.js';
import type { Trade } from '../types.js';
import { getStopStatus } from './cart-route.js';

/** What a timeline stop does when used */
export interface RouteTimelineDeps {
    /** Mark a shop stop collected, or not collected */
    readonly toggleStopCompletion: (stop: RouteStop, route: RouteStop[]) => void;
    /** Show a stop's shop on the map (outside navigation) */
    readonly showOnMap: (stop: RouteStop, y: number) => void;
    /** Whether a stop's shop no longer has its item for sale (cart/stop-availability.ts) */
    readonly isSoldOut: (trade: Trade) => boolean;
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

/** The mark of a stop not collected yet */
const OPEN_MARK = html`<span class="timeline-mark"></span>`;

/**
 * The stop's leading action: marks a shop stop collected or not. A dot
 * while open (filled for the next stop during navigation), a check when collected.
 * @param stop - Route stop
 * @param status - Whether it is collected, next or still to come
 * @param onToggle - Marks a shop stop collected or not
 * @returns The button
 */
function dotTemplate(stop: RouteStop, status: string, onToggle: () => void): TemplateResult {
    const completed = status === 'completed';
    const onClick = stop.type === 'shop'
        ? (event: Event): void => {
            event.stopPropagation();
            onToggle();
        }
        : undefined;
    return html`<button type="button" class="icon-button dialog-row-lead timeline-dot"
        aria-label=${completed ? 'Mark incomplete' : 'Mark complete'} title=${completed ? 'Collected: mark it not collected' : 'Mark collected'}
        @click=${onClick}>${completed ? extraIcon('check') : OPEN_MARK}</button>`;
}

/**
 * Create the timeline stop factory
 * @param deps - What using a stop does
 * @returns Function that creates a stop's row, to render in a list lit owns (rows update in place: the focus stays)
 */
export function createRouteTimeline(deps: RouteTimelineDeps): (stop: RouteStop, stopIndex: number, route: RouteStop[], forNavPanel?: boolean) => TemplateResult {
    /**
     * Create a timeline stop: a dialog row (ADR-036) of the collected toggle,
     * what to hand over and get there in all (give → get) over the shop, and
     * the coordinates in both worlds
     *
     * @param stop - Route stop data (shop or portal)
     * @param stopIndex - Index of this stop in the route array
     * @param route - Full route array for status calculation
     * @param forNavPanel If true, hide coordinates (shown on map instead)
     * @returns The stop's row
     */
    return (stop: RouteStop, stopIndex: number, route: RouteStop[], forNavPanel = false): TemplateResult => {
        const status = getStopStatus(stop, stopIndex);
        const netherClass = isNether(stop.world) ? ' timeline-stop-nether' : '';
        const dot = dotTemplate(stop, status, () => { deps.toggleStopCompletion(stop, route); });
        const item = stop.cartItem;
        if (!item) {
            return html`<div class="dialog-row timeline-stop timeline-stop-${stop.type}${netherClass} timeline-status-${status}">${dot}</div>`;
        }
        const coords = getStopCoords(stop);
        const shopLabel = item.trade.shopName ?? item.trade.shopOwner;
        const soldOut = deps.isSoldOut(item.trade);
        const showOnMap = (): void => {
            if (navigationStore.isActive) {
                deps.toggleStopCompletion(stop, route);
            } else {
                deps.showOnMap(stop, item.trade.y);
            }
        };

        return html`<div class="dialog-row timeline-stop timeline-stop-${stop.type}${netherClass} timeline-status-${status}${soldOut ? ' timeline-stop--sold-out' : ''}">
            ${dot}
            <button type="button" class="dialog-row-main timeline-content" @click=${showOnMap}>
                <span class="dialog-row-title stop-text trade-line">${tradeLineTemplate(describeTradeLine(item.trade, { times: item.quantity }))}</span>
                ${shopLabel ? html`<span class="dialog-row-meta stop-shop">${shopLabel}</span>` : nothing}
                ${soldOut ? html`<span class="dialog-row-meta stop-sold-out" title="The shop has none left to sell, or its chest is full">Sold out</span>` : nothing}
            </button>
            ${forNavPanel ? nothing : html`<span class="dialog-row-figures stop-coords">
                <span class="dialog-row-figure coord-ow" title="Overworld">${coords.overworld}</span>
                <span class="dialog-row-meta coord-nether" title="Nether">${coords.nether}</span>
            </span>`}
        </div>`;
    };
}