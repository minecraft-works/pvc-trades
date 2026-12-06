/**
 * The Route tab's copy buttons: the stops not yet complete, in route order,
 * as a chat message or as coordinates, to the clipboard. Loaded on demand
 * (ADR-021).
 *
 * @module cart/route-copy
 */

import { showToast } from '../rendering/toast.js';
import { computeRoute, getRemainingStops } from './cart-route.js';
import { describeCopiedRoute, formatRouteChat, formatRouteCoordinates } from './route-text.js';

/** What the route is copied as */
export type RouteCopyFormat = 'chat' | 'coordinates';

/**
 * Copy the open stops of the route, in the order the Route tab lists them
 * @param format - A chat message or a list of coordinates
 */
export async function copyRoute(format: RouteCopyFormat): Promise<void> {
    const route = computeRoute();
    const stops = getRemainingStops(route).flatMap(stop => stop.cartItem ? [stop.cartItem] : []);
    if (stops.length === 0) {
        showToast({ message: 'No stops left to copy', tone: 'alert' });
        return;
    }
    const chat = format === 'chat' ? formatRouteChat(stops) : undefined;
    const text = chat?.text ?? formatRouteCoordinates(stops);
    try {
        await navigator.clipboard.writeText(text);
    } catch {
        showToast({ message: "Couldn't copy the route", tone: 'alert' });
        return;
    }
    showToast({ message: describeCopiedRoute({
        copied: chat?.stopCount ?? stops.length,
        remaining: stops.length,
        skippedCompleted: stops.length < route.length,
    }) });
}
