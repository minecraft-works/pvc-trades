/**
 * Where the Collectables view and its tab's count find the collectables
 * besides the trades (ADR-057, ADR-058), each loaded once: the app's mapping
 * rules (`trade_conversions.json`, read by the data loader already, so the
 * file is cached) undone, so a mapped item gets its game type and name back,
 * and the items players' game mods saw (`GET /collectables` of the history
 * Worker, cached there for ten minutes). Either is left out when it can't be
 * had.
 *
 * @module collectables/collectable-sources-loader
 */

import { parseCollectablesIndex, type SeenCollectable } from '../contracts/collectables.js';
import { MappingRuleGuard } from '../data-loader/mapping-rules.js';
import * as g from '../guards.js';
import type { Item } from '../types.js';
import { restoreMapped } from './collectable-items.js';

let restore: Promise<(item: Item) => Item> | undefined;
let seen: Promise<readonly SeenCollectable[]> | undefined;
/** What the game mods saw, once loaded */
let seenItems: readonly SeenCollectable[] = [];

/**
 * Fetch the rules
 * @returns The restore function
 */
async function fetchRestore(): Promise<(item: Item) => Item> {
    try {
        const response = await fetch(`${import.meta.env.BASE_URL}trade_conversions.json`);
        const rules = g.validate(g.array(MappingRuleGuard), response.ok ? await response.json() : undefined);
        return restoreMapped(rules ?? []);
    } catch {
        return restoreMapped([]);
    }
}

/**
 * Fetch what the game mods saw
 * @param historyUrl - The history Worker
 * @returns The items; none when it can't be reached
 */
async function fetchSeen(historyUrl: string): Promise<readonly SeenCollectable[]> {
    try {
        const response = await fetch(new URL('collectables', historyUrl));
        return response.ok ? parseCollectablesIndex(await response.json())?.items ?? [] : [];
    } catch {
        return [];
    }
}

/**
 * The mapping rules undone, loaded once
 * @returns The restore function
 */
export async function loadRestore(): Promise<(item: Item) => Item> {
    restore ??= fetchRestore();
    return restore;
}

/**
 * The items players' game mods saw, loaded once (by the view: the tab's count doesn't ask for them)
 * @param historyUrl - The history Worker; without one, none
 * @returns The items
 */
export async function loadSeen(historyUrl: string | undefined): Promise<readonly SeenCollectable[]> {
    if (historyUrl === undefined) { return []; }
    seen ??= fetchSeen(historyUrl).then((items) => {
        seenItems = items;
        return items;
    });
    return seen;
}

/**
 * What the game mods saw, if the view loaded it already
 * @returns The items; none before
 */
export function seenSoFar(): readonly SeenCollectable[] {
    return seenItems;
}
