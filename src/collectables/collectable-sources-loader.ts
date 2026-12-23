/**
 * Where the Collectables view and its tab's count find the collectables
 * besides the trades (ADR-057, ADR-058), each loaded once: the app's mapping
 * rules (`trade_conversions.json`, read by the data loader already, so the
 * file is cached) undone, so a mapped item gets its game type and name back,
 * and the items players' game mods saw (`GET /collectables` of the history
 * Worker, cached there for ten minutes). Either is left out when it can't be
 * had, and asked for again the next time (ADR-067 §4).
 *
 * @module collectables/collectable-sources-loader
 */

import { parseCollectablesIndex, type SeenCollectable } from '../contracts/collectables.js';
import { MappingRuleGuard } from '../data-loader/mapping-rules.js';
import * as g from '../guards.js';
import { LoadCache } from '../load-cache.js';
import type { Item } from '../types.js';
import { restoreMapped } from './collectable-items.js';

/** The rules undone, and what the game mods saw (by history Worker), each loaded once; a failure is tried again */
const restores = new LoadCache<(item: Item) => Item>();
const seen = new LoadCache<readonly SeenCollectable[]>();

/** What the game mods saw, once loaded */
let seenItems: readonly SeenCollectable[] = [];

/**
 * Fetch the rules
 * @returns The restore function, or undefined when the rules can't be had
 */
async function fetchRestore(): Promise<((item: Item) => Item) | undefined> {
    const response = await fetch(`${import.meta.env.BASE_URL}trade_conversions.json`);
    const rules = g.validate(g.array(MappingRuleGuard), response.ok ? await response.json() : undefined);
    return rules ? restoreMapped(rules) : undefined;
}

/**
 * Fetch what the game mods saw
 * @param historyUrl - The history Worker
 * @returns The items, or undefined when they can't be had
 */
async function fetchSeen(historyUrl: string): Promise<readonly SeenCollectable[] | undefined> {
    const response = await fetch(new URL('collectables', historyUrl));
    return response.ok ? parseCollectablesIndex(await response.json())?.items : undefined;
}

/**
 * The mapping rules undone, loaded once
 * @returns The restore function; without the rules, one that keeps every item as it is
 */
export async function loadRestore(): Promise<(item: Item) => Item> {
    return await restores.load('rules', fetchRestore) ?? restoreMapped([]);
}

/**
 * The items players' game mods saw, loaded once (by the view: the tab's count doesn't ask for them)
 * @param historyUrl - The history Worker; without one, none
 * @returns The items; none while they can't be had
 */
export async function loadSeen(historyUrl: string | undefined): Promise<readonly SeenCollectable[]> {
    if (historyUrl === undefined) { return []; }
    const items = await seen.load(historyUrl, () => fetchSeen(historyUrl));
    if (items) { seenItems = items; }
    return items ?? [];
}

/**
 * What the game mods saw, if the view loaded it already
 * @returns The items; none before
 */
export function seenSoFar(): readonly SeenCollectable[] {
    return seenItems;
}