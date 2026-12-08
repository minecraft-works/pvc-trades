/**
 * `GET /shop-deals` of the history Worker (ADR-046): every shop's tradable
 * offers with their Deal %, for the game mod. The snapshot job writes the
 * document hourly (scripts/history/shop-deals.ts, table `shop_deals`); this
 * serves its stored JSON text as is: parsing ~0.7 MB would cost more CPU than
 * the Free plan's 10 ms. → docs/shop-deals.md. Without a document yet:
 * `{ "v": 1, "at": 0, "shops": [] }`.
 */

/** The part of a D1 database binding used here (see `D1Database` in index.ts) */
interface ShopDealsDatabase {
    prepare: (query: string) => {
        all: () => Promise<{ results: readonly Record<string, unknown>[] }>;
    };
}

/** Version of the document's shape; must match SHOP_DEALS_VERSION in scripts/history/shop-deals.ts */
const SHOP_DEALS_VERSION = 1;

/**
 * Cache lifetime: a document changes once an hour, and the mod asks again
 * with its entity tag, so a 304 is the usual answer
 */
const SHOP_DEALS_CACHE_CONTROL = 'public, max-age=600, stale-while-revalidate=3600';

/** The latest document read: an isolate answers repeats for the same snapshot without reading the body again */
let cached: { readonly ts: number; readonly body: string } | undefined;

/**
 * Answer `GET /shop-deals`, without CORS headers; index.ts adds them, and answers 304
 * when the client's copy is current (the body comes from the isolate's memory then)
 * @param database - Database
 * @returns The document with its entity tag
 */
export async function respondShopDeals(database: ShopDealsDatabase): Promise<Response> {
    const { results } = await database.prepare('SELECT ts FROM shop_deals WHERE id = 1').all();
    const ts = typeof results[0]?.['ts'] === 'number' ? results[0]['ts'] : 0;
    const headers = {
        'Content-Type': 'application/json',
        'Cache-Control': SHOP_DEALS_CACHE_CONTROL,
        ETag: `"${String(ts)}-d${String(SHOP_DEALS_VERSION)}"`,
    };
    if (ts === 0) { return Response.json({ v: SHOP_DEALS_VERSION, at: 0, shops: [] }, { headers }); }
    if (cached?.ts !== ts) {
        const stored = await database.prepare('SELECT ts, body FROM shop_deals WHERE id = 1').all();
        const [row] = stored.results;
        const body = row?.['body'];
        if (typeof body !== 'string' || row?.['ts'] !== ts) { throw new Error('shop_deals changed while it was read'); }
        cached = { ts, body };
    }
    return new Response(cached.body, { headers });
}
