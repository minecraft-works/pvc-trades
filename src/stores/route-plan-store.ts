/**
 * The route's mode, kept in localStorage and synced with the account's route
 * (ADR-050): **dynamic** plans the open stops again from where the player is,
 * always the shortest; **static** keeps an order (a chain's, or the route as
 * it was when the player chose it) and only skips what is collected. Plain
 * functions, as only lazy code (the route, sync) reads it.
 *
 * @module stores/route-plan-store
 */

import * as v from 'valibot';

import { STORAGE_KEYS } from '../constants/storage-keys.js';

/** How the route orders its stops */
export type RouteMode = 'dynamic' | 'static';

/** The route's mode, and a static route's trade keys in visiting order */
export interface RoutePlan {
    readonly mode: RouteMode;
    readonly order: readonly string[];
}

const RoutePlanSchema = v.object({
    mode: v.picklist(['dynamic', 'static']),
    order: v.array(v.string()),
});

const DYNAMIC: RoutePlan = { mode: 'dynamic', order: [] };

const listeners: ((plan: RoutePlan) => void)[] = [];

let current: RoutePlan | undefined;

/**
 * The route's plan: dynamic until the player chooses static
 * @returns Mode and static order
 */
export function getRoutePlan(): RoutePlan {
    if (current) { return current; }
    let stored: unknown;
    try {
        stored = JSON.parse(localStorage.getItem(STORAGE_KEYS.ROUTE_PLAN) ?? 'null');
    } catch {
        stored = undefined;
    }
    const parsed = v.safeParse(RoutePlanSchema, stored);
    current = parsed.success ? parsed.output : DYNAMIC;
    return current;
}

/**
 * Keep a plan without telling anyone: a static route's order as the cart changed it
 * @param plan - The plan
 */
export function rememberRoutePlan(plan: RoutePlan): void {
    current = plan;
    try {
        localStorage.setItem(STORAGE_KEYS.ROUTE_PLAN, JSON.stringify(plan));
    } catch {
        // Storage unavailable: the plan holds for this visit
    }
}

/**
 * Change the plan (the player chose a mode, or re-planned a static route) and tell the listeners
 * @param plan - The new plan; a dynamic one keeps no order
 */
export function setRoutePlan(plan: RoutePlan): void {
    const next = plan.mode === 'dynamic' ? DYNAMIC : plan;
    const previous = getRoutePlan();
    if (previous.mode === next.mode && previous.order.join('\n') === next.order.join('\n')) { return; }
    rememberRoutePlan(next);
    for (const listener of listeners) { listener(next); }
}

/**
 * Register a callback for every change of the plan
 * @param listener - Called with the new plan
 */
export function onRoutePlanChange(listener: (plan: RoutePlan) => void): void {
    listeners.push(listener);
}
