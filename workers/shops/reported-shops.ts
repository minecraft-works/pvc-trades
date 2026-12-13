/**
 * Server shops the game mod reported (ADR-048): a player opened a shopkeeper's
 * trade window in the game and sent its offers (`POST /shops` of the sync
 * Worker, docs/sync-protocol.md). The sync Worker's `ShopReports` object
 * publishes them to the admin shops' KV namespace under {@link REPORTED_SHOPS_KV_KEY};
 * the shops Worker reads them back and merges them into the mapper's admin
 * shops: at a place the mapper knows, the trades the mapper lacks are added
 * (its own trades stay as they are, so trade keys and carts stay the same); at
 * a new place the reported shop is added. Pure apart from the KV access and
 * the shops Worker's small in-memory copy.
 *
 * @module workers/shops/reported-shops
 */

import * as v from 'valibot';

import { type ReportedShop, type ReportedShopItem, ReportedShopSchema } from '../../src/contracts/reported-shops.js';
import type { KvStore } from './kv-store.js';

/** KV key of the reported shops, in the admin shops' namespace */
export const REPORTED_SHOPS_KV_KEY = 'reported-admin-shops';

/** Most reported shops kept; the ones seen longest ago go first */
export const MAX_REPORTED_SHOPS = 200;

/** A reported shop nobody reported again for this long is dropped (the shopkeeper may be gone) */
export const REPORTED_SHOP_TTL_MS = 90 * 24 * 3_600_000;

/** A report of a shop that changed nothing is only stored again after this long, to keep KV writes few */
const UNCHANGED_REWRITE_MS = 24 * 3_600_000;

/** How long the shops Worker reuses its copy before reading KV again */
const MEMORY_TTL_MS = 60_000;

/** Owner of every admin shop; must match ADMIN_SHOP_OWNER in admin-shops.ts and src/constants/game.ts */
const ADMIN_SHOP_OWNER = 'Server Admins';

/** Stock the mapper gives every admin trade: a placeholder for unlimited (ADR-024) */
const ADMIN_STOCK = 93_313;

/** Two places this close (blocks, in x and z) are one shopkeeper: the mapper and the game round differently */
const SAME_PLACE_XZ = 1;
/** …and this close in height */
const SAME_PLACE_Y = 2;

/** The shop feed's name of each world */
const FEED_WORLDS: Readonly<Record<ReportedShop['world'], string>> = {
    overworld: 'World',
    the_nether: 'World_nether',
    the_end: 'World_the_end',
};

/** A reported shop and when it was last reported (ms since the epoch) */
export interface StoredReportedShop extends ReportedShop {
    readonly at: number;
}

const StoredSchema = v.object({
    shops: v.array(v.object({ ...ReportedShopSchema.entries, at: v.pipe(v.number(), v.safeInteger(), v.minValue(0)) })),
});

/** A place in the world */
interface Place {
    readonly x: number;
    readonly y: number;
    readonly z: number;
    readonly world: string;
}

/**
 * Whether two places are the same shopkeeper
 * @param a - Place
 * @param b - Place
 * @returns True when in one world and within a block or two
 */
function isSamePlace(a: Place, b: Place): boolean {
    return a.world === b.world && Math.abs(a.x - b.x) <= SAME_PLACE_XZ && Math.abs(a.z - b.z) <= SAME_PLACE_XZ && Math.abs(a.y - b.y) <= SAME_PLACE_Y;
}

/**
 * The world of a shop in the feed, as the protocol names it
 * @param world - e.g. `World`, `World_nether`
 * @returns `overworld`, `the_nether` or `the_end`
 */
function worldId(world: string): string {
    const lower = world.toLowerCase();
    if (lower.includes('nether')) { return 'the_nether'; }
    return lower.includes('end') ? 'the_end' : 'overworld';
}

/**
 * The place of a shop in the feed
 * @param shop - Shop as the mapper gives it
 * @returns Its place, or undefined when it has none
 */
function feedPlace(shop: object): Place | undefined {
    const location: unknown = Reflect.get(shop, 'location');
    const world: unknown = Reflect.get(shop, 'world');
    if (typeof location !== 'string' || typeof world !== 'string') { return undefined; }
    const [x, y, z] = location.split(',').map(part => Math.floor(Number(part)));
    if (x === undefined || y === undefined || z === undefined || ![x, y, z].every(value => Number.isFinite(value))) { return undefined; }
    return { x, y, z, world: worldId(world) };
}

/**
 * Read the stored reported shops
 * @param kv - The admin shops' namespace
 * @returns The shops; none when nothing (valid) is stored
 */
async function readReportedShops(kv: KvStore): Promise<StoredReportedShop[]> {
    try {
        const raw = await kv.get(REPORTED_SHOPS_KV_KEY);
        const parsed = v.safeParse(StoredSchema, raw ? JSON.parse(raw) : undefined);
        return parsed.success ? parsed.output.shops : [];
    } catch {
        return [];
    }
}

/**
 * Store the reported shops
 * @param kv - The admin shops' namespace
 * @param shops - Every reported shop
 */
export async function writeReportedShops(kv: KvStore, shops: readonly StoredReportedShop[]): Promise<void> {
    await kv.put(REPORTED_SHOPS_KV_KEY, JSON.stringify({ shops }));
}

/**
 * Take in a report: it replaces the shop at its place, expired shops are
 * dropped, and the list stays within {@link MAX_REPORTED_SHOPS}
 * @param stored - The reported shops so far
 * @param shop - The new report
 * @param now - Current time (ms since the epoch)
 * @returns The new list, and whether it needs storing (a repeat of a recent report doesn't)
 */
export function addReportedShop(
    stored: readonly StoredReportedShop[],
    shop: ReportedShop,
    now: number,
): { readonly shops: StoredReportedShop[]; readonly changed: boolean } {
    const previous = stored.find(other => isSamePlace(other, shop));
    if (previous && now - previous.at < UNCHANGED_REWRITE_MS && JSON.stringify({ ...previous, at: 0 }) === JSON.stringify({ ...shop, at: 0 })) {
        return { shops: [...stored], changed: false };
    }
    const kept = stored.filter(other => other !== previous && now - other.at < REPORTED_SHOP_TTL_MS);
    const shops = [...kept, { ...shop, at: now }]
        .toSorted((a, b) => b.at - a.at)
        .slice(0, MAX_REPORTED_SHOPS);
    return { shops, changed: true };
}

/**
 * An item as the feed writes it
 * @param item - Reported item
 * @returns Feed item, with its enchantments always present
 */
function toFeedItem(item: ReportedShopItem): object {
    return { ...item, enchant: item.enchant ?? {} };
}

/**
 * The feed's recipe of a reported trade
 * @param trade - Reported trade
 * @returns Recipe with the admin stock placeholder
 */
function toFeedRecipe(trade: ReportedShop['trades'][number]): object {
    const [first, second] = trade.costs;
    return {
        ...(first && { item1: toFeedItem(first) }),
        ...(second && { item2: toFeedItem(second) }),
        resultItem: toFeedItem(trade.result),
        stock: ADMIN_STOCK,
    };
}

/**
 * What identifies an item in a trade, whatever the wording of its lore
 * @param item - Item from the feed or a report
 * @returns Type, name, amount and enchantments, or '' for no item
 */
function itemIdentity(item: unknown): string {
    if (typeof item !== 'object' || item === null) { return ''; }
    const enchant: unknown = Reflect.get(item, 'enchant');
    const levels = typeof enchant === 'object' && enchant !== null
        ? Object.entries(enchant).toSorted(([a], [b]) => a.localeCompare(b))
        : [];
    const name: unknown = Reflect.get(item, 'name');
    return JSON.stringify([Reflect.get(item, 'type'), typeof name === 'string' ? name : '', Reflect.get(item, 'amount'), levels]);
}

/**
 * What identifies a recipe of the feed
 * @param recipe - Recipe
 * @returns Its items' identities
 */
function recipeIdentity(recipe: object): string {
    return ['item1', 'item2', 'resultItem'].map(key => itemIdentity(Reflect.get(recipe, key))).join('|');
}

/**
 * A mapper shop with the trades the game saw that the mapper lacks: a report
 * never removes or changes the mapper's trades (anyone can claim to be a mod)
 * @param mapperShop - Shop from the mapper
 * @param reported - The same shop as reported
 * @returns The merged shop
 */
function mergeShop(mapperShop: object, reported: StoredReportedShop): object {
    const value: unknown = Reflect.get(mapperShop, 'recipes');
    const recipes = (Array.isArray(value) ? value : []).filter((recipe): recipe is object => typeof recipe === 'object' && recipe !== null);
    const known = new Set(recipes.map(recipe => recipeIdentity(recipe)));
    const added = reported.trades.map(trade => toFeedRecipe(trade)).filter(recipe => !known.has(recipeIdentity(recipe)));
    const shopName: unknown = Reflect.get(mapperShop, 'shopName');
    return {
        ...mapperShop,
        shopName: typeof shopName === 'string' && shopName !== '' ? shopName : reported.name,
        recipes: [...recipes, ...added],
        reportedAt: reported.at,
    };
}

/**
 * The admin shops with the reported ones merged in
 * @param adminShops - Admin shops from the mapper
 * @param reported - Shops reported from the game
 * @returns Admin shops: a reported shop replaces the trades of the mapper's shop at its place, or is added
 */
export function mergeReportedShops(adminShops: readonly object[], reported: readonly StoredReportedShop[]): object[] {
    const matches = adminShops.map((shop) => {
        const place = feedPlace(shop);
        return place && reported.find(candidate => isSamePlace(candidate, place));
    });
    const merged = adminShops.map((shop, index) => {
        const match = matches[index];
        return match ? mergeShop(shop, match) : shop;
    });
    const added = reported.filter(shop => !matches.includes(shop)).map(shop => ({
        shopName: shop.name,
        shopOwner: ADMIN_SHOP_OWNER,
        location: `${String(shop.x)}, ${String(shop.y)}, ${String(shop.z)}`,
        world: FEED_WORLDS[shop.world],
        recipes: shop.trades.map(toFeedRecipe),
        reportedAt: shop.at,
    }));
    return [...merged, ...added];
}

/**
 * Leave out the reported shops at the place of a player shop: the game mod
 * can't tell a server shop from a player's, so a report there would list the
 * player's shop a second time, as an admin shop
 * @param adminShops - Admin shops, reported ones merged in
 * @param playerShops - The map server's shops
 * @returns The admin shops without those reported where a player has a shop
 */
export function withoutPlayerShopPlaces(adminShops: readonly object[], playerShops: readonly unknown[]): object[] {
    const reported = adminShops.filter(shop => Reflect.has(shop, 'reportedAt'));
    if (reported.length === 0) { return [...adminShops]; }
    const playerPlaces = playerShops
        .map(shop => (typeof shop === 'object' && shop !== null ? feedPlace(shop) : undefined))
        .filter(place => place !== undefined);
    return adminShops.filter((shop) => {
        if (!Reflect.has(shop, 'reportedAt')) { return true; }
        const place = feedPlace(shop);
        return !place || !playerPlaces.some(player => isSamePlace(player, place));
    });
}

let memory: { readonly shops: readonly StoredReportedShop[]; readonly json: string; readonly expiresAt: number } | undefined;

/** Forget the in-memory copy (tests only) */
export function resetReportedShops(): void {
    memory = undefined;
}

/**
 * The reported shops for the shops Worker: read from KV at most once a minute
 * @param kv - The admin shops' namespace, if bound
 * @param now - Current time (ms since the epoch)
 * @returns The shops; the same array as before while nothing changed, so callers can compare by identity
 */
export async function getReportedShops(kv: KvStore | undefined, now: number = Date.now()): Promise<readonly StoredReportedShop[]> {
    if (!kv) { return []; }
    if (memory && now < memory.expiresAt) { return memory.shops; }
    const stored = await readReportedShops(kv);
    const read = stored.filter(shop => now - shop.at < REPORTED_SHOP_TTL_MS);
    const json = JSON.stringify(read);
    const shops = memory?.json === json ? memory.shops : read;
    memory = { shops, json, expiresAt: now + MEMORY_TTL_MS };
    return shops;
}
