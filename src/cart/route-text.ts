/**
 * Pure text for copying the route from the cart dialog's Route tab: one chat
 * message that fits Minecraft's chat line, or the coordinates with one stop
 * per line, and the toast that says what was copied.
 *
 * @module cart/route-text
 */

import { MINECRAFT_CHAT_MAX_LENGTH, WORLDS } from '../constants/game.js';
import { isNether } from '../map/worlds.js';
import { formatTradeLine, type TradeLineTrade } from '../trade-line.js';
import { describeLocation } from '../trade-share.js';
import type { Trade } from '../types.js';

/** A stop of the route, as far as its text needs it (a cart item) */
export interface RouteTextStop {
    /** How many times the trade is bought */
    readonly quantity: number;
    readonly trade: TradeLineTrade & Readonly<Pick<Trade, 'shopName' | 'shopOwner' | 'x' | 'y' | 'z' | 'world'>>;
}

/** A route as one chat message */
export interface RouteChatMessage {
    /** The message, at most the chat's length */
    readonly text: string;
    /** How many stops (the first ones) it names; the rest are counted as "+N more" */
    readonly stopCount: number;
}

const CHAT_PREFIX = 'Route: ';
const CHAT_SEPARATOR = '; ';

/**
 * A stop as the chat message names it: what to hand over and what it gets
 * in all (give → get), in the wording of the single-trade chat sentence
 * @param stop - Route stop
 * @param number - Its place in the route, from 1
 * @returns e.g. "1) 2× Emerald → 2× Diamond from Valeria at 120, 64, -300"
 */
function describeChatStop(stop: RouteTextStop, number: number): string {
    const { trade } = stop;
    const seller = trade.shopOwner ?? trade.shopName;
    const from = seller ? ` from ${seller}` : '';
    return `${number}) ${formatTradeLine(trade, { times: stop.quantity })}${from} at ${describeLocation(trade)}`;
}

/**
 * Text cut to a length, with an ellipsis when cut
 * @param text - Text
 * @param length - Longest result
 * @returns The text, or its start and "…"
 */
function truncate(text: string, length: number): string {
    return text.length <= length ? text : `${text.slice(0, Math.max(0, length - 1))}…`;
}

/**
 * The route as one message to paste in Minecraft's chat, which takes at most
 * {@link MINECRAFT_CHAT_MAX_LENGTH} characters: the stops in order, as many as
 * fit, and "+N more" for the rest.
 * @param stops - Stops in route order
 * @param maxLength - Longest message
 * @returns The message and how many stops it names
 * @example
 * formatRouteChat(stops).text
 * // "Route: 1) 1× Diamond → 1× Emerald from TestOwner at 100, 64, 200; 2) 3× Emerald → 3× Blaze Rod from Nether at 100, 64, 50 in the Nether"
 */
export function formatRouteChat(stops: readonly RouteTextStop[], maxLength: number = MINECRAFT_CHAT_MAX_LENGTH): RouteChatMessage {
    if (stops.length === 0) { return { text: '', stopCount: 0 }; }
    const parts = stops.map((stop, index) => describeChatStop(stop, index + 1));
    const more = (shown: number): string => shown < stops.length ? `${CHAT_SEPARATOR}+${stops.length - shown} more` : '';
    for (let shown = parts.length; shown > 1; shown--) {
        const text = `${CHAT_PREFIX}${parts.slice(0, shown).join(CHAT_SEPARATOR)}${more(shown)}`;
        if (text.length <= maxLength) { return { text, stopCount: shown }; }
    }
    // Even the first stop alone is too long (very long names): cut it
    const room = maxLength - CHAT_PREFIX.length - more(1).length;
    return { text: `${CHAT_PREFIX}${truncate(parts[0] ?? '', room)}${more(1)}`, stopCount: 1 };
}

/**
 * Where a stop is, in its own world and the matching place in the other one,
 * as the Route tab shows both
 * @param trade - The stop's trade
 * @returns e.g. "-444 64 456 overworld (nether -55 57)" or "100 64 50 nether (overworld 800 400)"
 */
function describeStopCoordinates(trade: RouteTextStop['trade']): string {
    const { x, y, z, world } = trade;
    const here = `${x} ${y} ${z}`;
    if (isNether(world)) {
        return `${here} nether (overworld ${x * WORLDS.NETHER_RATIO} ${z * WORLDS.NETHER_RATIO})`;
    }
    if (world.toLowerCase().includes('end')) { return `${here} end`; }
    return `${here} overworld (nether ${Math.round(x / WORLDS.NETHER_RATIO)} ${Math.round(z / WORLDS.NETHER_RATIO)})`;
}

/**
 * The route's coordinates, one numbered stop per line in route order, each
 * with what to hand over and what it gets in all (give → get)
 * @param stops - Stops in route order
 * @returns e.g. "1. 12× Diamond block → 1× Elytra — enchant (xNightyy): -444 64 456 overworld (nether -55 57)"
 */
export function formatRouteCoordinates(stops: readonly RouteTextStop[]): string {
    return stops.map((stop, index) => {
        const { shopName, shopOwner } = stop.trade;
        const shop = shopName && shopOwner ? `${shopName} (${shopOwner})` : shopName ?? shopOwner;
        const label = shop ? ` — ${shop}` : '';
        return `${index + 1}. ${formatTradeLine(stop.trade, { times: stop.quantity })}${label}: ${describeStopCoordinates(stop.trade)}`;
    }).join('\n');
}

/** What was copied, for the toast */
export interface CopiedRoute {
    /** Stops in the copied text */
    readonly copied: number;
    /** Stops not yet complete */
    readonly remaining: number;
    /** Whether some stops were left out because they are complete */
    readonly skippedCompleted: boolean;
}

/**
 * The toast after copying the route
 * @param copied - What was copied
 * @returns e.g. "Copied 3 stops", "Copied 2 remaining stops" or
 *   "Copied 5 of 8 stops: a chat message holds 256 characters"
 */
export function describeCopiedRoute(copied: CopiedRoute): string {
    const remaining = copied.skippedCompleted ? ' remaining' : '';
    const noun = copied.remaining === 1 ? 'stop' : 'stops';
    if (copied.copied < copied.remaining) {
        return `Copied ${copied.copied} of ${copied.remaining}${remaining} ${noun}: a chat message holds ${MINECRAFT_CHAT_MAX_LENGTH} characters`;
    }
    return `Copied ${copied.copied}${remaining} ${noun}`;
}
