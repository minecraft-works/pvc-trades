/**
 * Admin shops for the shops Worker.
 *
 * The map server's shop list only holds player shops; the admin shops (spawn
 * villagers etc.) come from the community mapper. They almost never change, so
 * they are fetched at most once a week. The copy is kept in a KV namespace
 * (when bound), which survives Worker restarts, and in memory in front of it.
 * A failing mapper never breaks anything: the last good copy keeps being used.
 */

import * as v from 'valibot';

import type { KvStore } from './kv-store.js';

export interface AdminShopsSource {
    /** Mapper API URL listing all shops (`…/api/v2/fetch/all`); no admin shops when unset */
    readonly url: string | undefined;
    /** Persistent copy shared across Worker restarts; memory only when unset */
    readonly kv: KvStore | undefined;
}

export interface AdminShops {
    readonly shops: readonly object[];
    /** Serialised shops, to tell whether a refresh changed anything */
    readonly json: string;
}

interface MemoryCache {
    readonly value: AdminShops | undefined;
    readonly expiresAt: number;
}

/**
 * Owner given to admin shops. The mapper calls it `##ADMIN##`, which would be
 * shown as-is. The space makes it an invalid Minecraft username, so it can
 * never collide with a real player. Must match ADMIN_SHOP_OWNER in
 * src/constants/game.ts (the Worker is deployed separately and can't import it).
 */
const ADMIN_SHOP_OWNER = 'Server Admins';

/** Marker the mapper uses as `shopOwner` for admin shops */
const MAPPER_ADMIN_OWNER = '##ADMIN##';

/** How long the admin shops are reused before asking the mapper again (one week) */
const ADMIN_CACHE_MS = 7 * 24 * 3_600_000;

/** How soon to retry the mapper after a failed request */
const ADMIN_RETRY_MS = 15 * 60_000;

const KV_KEY = 'admin-shops';

const MapperSchema = v.looseObject({ shops: v.looseObject({ data: v.array(v.unknown()) }) });

const AdminShopSchema = v.looseObject({
    shopOwner: v.literal(MAPPER_ADMIN_OWNER),
    recipes: v.array(v.unknown()),
});

const StoredSchema = v.object({ fetchedAt: v.number(), shops: v.array(v.looseObject({})) });

interface Stored {
    readonly fetchedAt: number;
    readonly shops: readonly object[];
}

let memory: MemoryCache | undefined;

/** Forget the cached admin shops (tests only) */
export function resetAdminShops(): void {
    memory = undefined;
}

async function loadFromMapper(url: string): Promise<Stored | undefined> {
    try {
        const response = await fetch(url, { headers: { 'User-Agent': 'pvc-trades-shops-worker' } });
        if (!response.ok) { return undefined; }
        const parsed = v.safeParse(MapperSchema, await response.json());
        if (!parsed.success) { return undefined; }
        const shops = parsed.output.shops.data
            .map(shop => v.safeParse(AdminShopSchema, shop))
            .filter(result => result.success)
            .map(result => ({ ...result.output, shopOwner: ADMIN_SHOP_OWNER }));
        return { fetchedAt: Date.now(), shops };
    } catch {
        return undefined;
    }
}

async function readStored(kv: KvStore | undefined): Promise<Stored | undefined> {
    try {
        const raw = await kv?.get(KV_KEY);
        const parsed = v.safeParse(StoredSchema, raw ? JSON.parse(raw) : undefined);
        return parsed.success ? parsed.output : undefined;
    } catch {
        return undefined;
    }
}

async function writeStored(kv: KvStore | undefined, stored: Stored): Promise<void> {
    try {
        await kv?.put(KV_KEY, JSON.stringify(stored));
    } catch {
        // The in-memory copy still serves; the next refresh tries again
    }
}

/**
 * Remember admin shops in memory.
 * @param shops - Shops to remember, or undefined for none
 * @param expiresAt - When to look for newer shops
 * @returns The shops; the previous object when nothing changed, so callers can compare by identity
 */
function remember(shops: readonly object[] | undefined, expiresAt: number): AdminShops | undefined {
    const json = shops && JSON.stringify(shops);
    let value: AdminShops | undefined;
    if (shops && json !== undefined) {
        value = memory?.value?.json === json ? memory.value : { shops, json };
    }
    memory = { value, expiresAt };
    return value;
}

async function refresh(url: string, kv: KvStore | undefined): Promise<AdminShops | undefined> {
    const stored = await readStored(kv);
    if (stored && Date.now() - stored.fetchedAt < ADMIN_CACHE_MS) {
        return remember(stored.shops, stored.fetchedAt + ADMIN_CACHE_MS);
    }
    const loaded = await loadFromMapper(url);
    if (loaded) {
        await writeStored(kv, loaded);
        return remember(loaded.shops, loaded.fetchedAt + ADMIN_CACHE_MS);
    }
    return remember(stored?.shops ?? memory?.value?.shops, Date.now() + ADMIN_RETRY_MS);
}

/**
 * Get the admin shops: from memory, else from KV, else from the mapper (at most once a week).
 * Each request refreshes for itself; no request awaits another's promise (ADR-040).
 * @param source - Mapper URL and optional KV namespace
 * @returns The admin shops, or undefined when none are available
 */
export async function getAdminShops(source: AdminShopsSource): Promise<AdminShops | undefined> {
    if (source.url === undefined || source.url === '') { return undefined; }
    if (memory && Date.now() < memory.expiresAt) {
        return memory.value;
    }
    return refresh(source.url, source.kv);
}

/**
 * Append admin shops to an upstream shop list, as text: the map server's list
 * (`{"information":{…},"data":[…]}`, about 2 MB) is never parsed, which would
 * take more than the Free plan's 10 ms of CPU (ADR-040). The admin shops go
 * before the data array's closing bracket. A list of another shape is served
 * unchanged, without admin shops. A shop reported from the game at the place
 * of a player shop is left out by the page's pipeline
 * (src/data-loader/reported-shop-places.ts), which reads every shop anyway.
 * @param body - Upstream response body
 * @param admin - Admin shops to add
 * @returns The merged body, or the upstream body unchanged when it is not a shop list ending in its data array
 */
export function mergeAdminShops(body: string, admin: AdminShops): string {
    const items = admin.json.slice(1, -1);
    const end = body.trimEnd();
    if (items === '' || !end.endsWith(']}') || !body.includes('"data":[')) { return body; }
    const close = end.length - 2;
    const separator = end.slice(0, close).trimEnd().endsWith('[') ? '' : ',';
    return `${end.slice(0, close)}${separator}${items}]}`;
}
