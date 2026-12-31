/**
 * `GET /market-prices` of the history Worker: the 30-day smoothed reasonable
 * price of every active `(item, currency)` pair, used by the app's unified
 * valuation model (Exchange Rates, Deal %, Price Graph, Bulk planner, Chains).
 * The snapshot job writes the document hourly (`scripts/history/market-prices.ts`,
 * table `market_prices`); this serves its stored JSON text as is without parsing
 * it, keeping CPU far below the Free plan's 10 ms limit. Without a document yet:
 * `{ "v": 1, "at": 0, "prices": {} }`.
 */

/** Schema version of `/market-prices`; must match `MARKET_PRICES_VERSION` in `src/valuation/market-price.ts` */
const MARKET_PRICES_VERSION = 1;

/** The part of a D1 database binding used here (see `D1Database` in index.ts) */
interface MarketPricesDatabase {
    prepare: (query: string) => {
        all: () => Promise<{ results: readonly Record<string, unknown>[] }>;
    };
}

/** Cache lifetime: the document changes once an hour, and browsers revalidate with its entity tag */
const MARKET_PRICES_CACHE_CONTROL = 'public, max-age=600, stale-while-revalidate=3600';

/** The latest document read: an isolate answers repeats for the same snapshot without reading the body again */
let cached: { readonly ts: number; readonly body: string } | undefined;

/**
 * Answer `GET /market-prices`, without CORS headers; index.ts adds them, and
 * answers 304 when the client's copy is current.
 * @param database - Database
 * @returns The document with its entity tag
 */
export async function respondMarketPrices(database: MarketPricesDatabase): Promise<Response> {
    const { results } = await database.prepare('SELECT ts FROM market_prices WHERE id = 1').all();
    const ts = typeof results[0]?.['ts'] === 'number' ? results[0]['ts'] : 0;
    const headers = {
        'Content-Type': 'application/json',
        'Cache-Control': MARKET_PRICES_CACHE_CONTROL,
        ETag: `"${String(ts)}-m${String(MARKET_PRICES_VERSION)}"`,
    };
    if (ts === 0) { return Response.json({ v: MARKET_PRICES_VERSION, at: 0, prices: {} }, { headers }); }
    if (cached?.ts !== ts) {
        const stored = await database.prepare('SELECT ts, body FROM market_prices WHERE id = 1').all();
        const [row] = stored.results;
        const body = row?.['body'];
        if (typeof body !== 'string' || row?.['ts'] !== ts) { throw new Error('market_prices changed while it was read'); }
        cached = { ts, body };
    }
    return new Response(cached.body, { headers });
}
