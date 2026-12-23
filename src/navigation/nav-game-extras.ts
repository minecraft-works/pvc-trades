/**
 * The shop the player looks at in the game (`look` of the game mod's
 * `presence`, docs/sync-protocol.md): a ring on it on the navigation map,
 * with a tooltip that lists its trades, give → get. Gone when the game says
 * the player looks at no shop, or the map server gives the position.
 *
 * @module navigation/nav-look
 */

import { html, nothing, type TemplateResult } from 'lit-html';

import type { PresenceTravel } from '../contracts/limits.js';
import { leaflet } from '../map/leaflet.js';
import { toLeafletCoordsRelative } from '../map/map-math.js';
import type { ShopPlace } from '../map/player-schema.js';
import { TILE_CONFIG } from '../map/tile-loader.js';
import { extraIcon } from '../rendering/icons-extra.js';
import { renderToElement, replaceContent } from '../rendering/render.js';
import { tradeLineTemplate } from '../rendering/trade-line-view.js';
import { toViewCoords } from '../routing/route-optimizer.js';
import { findTradesAt } from '../search/shop-summary.js';
import { describeTradeLine } from '../trade-line.js';
import type { Trade } from '../types.js';
import type { NavState } from './nav-state.js';

/** The ring, in pixels: around a stop's marker */
const LOOK_MARKER_SIZE = 48;
/** The ring stacks under the player's marker, over the stops */
const LOOK_Z_INDEX = 500;
/** Words for each way of travelling: the marker's label for screen readers */
const TRAVEL_NAMES: Readonly<Record<PresenceTravel, string>> = {
    walk: 'Walking',
    swim: 'Swimming',
    elytra: 'Flying with an elytra',
    boat: 'In a boat',
    minecart: 'In a minecart',
    horse: 'On a horse',
    ride: 'Riding',
};

/** The marker's `data-travel` while the game doesn't say how the player travels: the plain dot */
const UNKNOWN_TRAVEL = 'unknown';
/** Most trades the tooltip lists; the rest are counted */
const MAX_LISTED_TRADES = 6;

/** Dependencies of {@link createNavLook} */
export interface NavLookDeps {
    navigationStore: { viewWorld: string };
    /** Every trade of the shop data */
    getTrades: () => readonly Trade[];
}

/** Public API */
export interface NavLook {
    /** Show the shop the game says the player looks at, or clear it */
    updateLook: () => void;
}

/**
 * The tooltip of the shop looked at: its name and its trades
 * @param trades - The shop's trades
 * @returns Template
 */
function lookTooltip(trades: readonly Trade[]): TemplateResult {
    const first = trades[0];
    if (!first) { return html`<span class="nav-look-empty">No trades known here</span>`; }
    const name = first.shopName ?? first.shopOwner;
    const more = trades.length - MAX_LISTED_TRADES;
    return html`
        ${name ? html`<strong class="nav-look-name">${name}</strong>` : nothing}
        <ul class="nav-look-trades">
            ${trades.slice(0, MAX_LISTED_TRADES).map(trade => html`<li>${tradeLineTemplate(describeTradeLine(trade))}</li>`)}
            ${more > 0 ? html`<li class="nav-look-more">and ${String(more)} more</li>` : nothing}
        </ul>
    `;
}

/**
 * Show how the player travels in the marker's dot, or the plain dot
 * @param marker - The player marker's element, if drawn
 * @param travel - Way of travelling; undefined when unknown
 */
export function showTravel(marker: HTMLElement | undefined, travel: PresenceTravel | undefined): void {
    const dot = marker?.querySelector('.nav-player-dot');
    if (!marker || !dot || marker.dataset['travel'] === (travel ?? UNKNOWN_TRAVEL)) { return; }
    if (travel === undefined) {
        marker.dataset['travel'] = UNKNOWN_TRAVEL;
        dot.replaceChildren();
        dot.removeAttribute('role');
        dot.removeAttribute('aria-label');
        return;
    }
    marker.dataset['travel'] = travel;
    replaceContent(dot, extraIcon(travel));
    dot.setAttribute('role', 'img');
    dot.setAttribute('aria-label', TRAVEL_NAMES[travel]);
}

/**
 * A key for a shop place, to tell whether the look changed
 * @param place - The place, if any
 * @returns Its key, or undefined
 */
function placeKey(place: ShopPlace | undefined): string | undefined {
    return place && `${String(place.x)},${String(place.y)},${String(place.z)},${place.world}`;
}

/**
 * Create the look highlight of the navigation map
 * @param state - Shared navigation state (holds the ring)
 * @param deps - View world and the trades
 * @returns Look controls
 */
export function createNavLook(state: NavState, deps: NavLookDeps): NavLook {
    /** The place the ring shows, and on which map */
    let drawn: { key: string; map: unknown } | undefined;

    function clear(): void {
        state.lookMarker?.remove();
        state.lookMarker = undefined;
        drawn = undefined;
    }

    function updateLook(): void {
        const look = state.session.game?.look;
        const key = placeKey(look);
        if (!look || key === undefined || !state.map) {
            clear();
            return;
        }
        if (drawn?.key === key && drawn.map === state.map && state.lookMarker) { return; }
        clear();
        const view = toViewCoords(look.x, look.z, look.world, deps.navigationStore.viewWorld);
        const { lat, lng } = toLeafletCoordsRelative(view.x, view.z, state.centerTileX, state.centerTileZ, TILE_CONFIG.tileSize);
        const trades = findTradesAt(deps.getTrades(), look);
        state.lookMarker = leaflet().marker([lat, lng], {
            icon: leaflet().divIcon({ className: 'nav-look-marker', iconSize: [LOOK_MARKER_SIZE, LOOK_MARKER_SIZE], iconAnchor: [LOOK_MARKER_SIZE / 2, LOOK_MARKER_SIZE / 2] }),
            interactive: false,
            keyboard: false,
            zIndexOffset: LOOK_Z_INDEX,
        })
            .bindTooltip(renderToElement(lookTooltip(trades)), { permanent: true, direction: 'top', className: 'nav-look-tooltip', offset: [0, -LOOK_MARKER_SIZE / 2] })
            .addTo(state.map);
        drawn = { key, map: state.map };
    }

    return { updateLook };
}
