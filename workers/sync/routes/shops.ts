/**
 * Server shops a game mod saw (ADR-048): `POST /shops`, kept by the
 * `ShopReports` object (shop-reports.ts), which publishes them for the shops
 * Worker.
 *
 * @module workers/sync/routes/shops
 */

import * as v from 'valibot';

import { ReportedShopSchema } from '../../../src/contracts/reported-shops.js';
import { error } from '../../shared/http.js';
import type { Route } from '../../shared/router.js';
import type { Env } from '../env.js';
import { internalRequest, readJson } from '../http.js';
import { SHOP_REPORTS_NAME } from '../shop-reports.js';
import { gameReporter } from './callers.js';

/**
 * Take in a server shop a game mod saw
 * @param request - `POST /shops` with a mod's token and the shop
 * @param env - Bindings
 * @returns 204 when published, 202 `{ status: "pending" }` from an account not trusted; 401 for a bad token,
 * 403 for a browser's, 429 above 10 a minute per account or IP address, 400 for an invalid shop, 503 without KV
 */
async function reportShop(request: Request, env: Env): Promise<Response> {
    if (!env.ADMIN_SHOPS_KV) { return error(503, 'unavailable'); }
    const reporter = await gameReporter(request, env, { kind: 'shop', limiter: env.RATE_LIMITER });
    if (reporter instanceof Response) { return reporter; }
    const body = await readJson(request);
    const shop = v.safeParse(ReportedShopSchema, body?.value);
    if (!shop.success) { return error(400, 'invalid'); }
    const reports = env.SHOP_REPORTS.get(env.SHOP_REPORTS.idFromName(SHOP_REPORTS_NAME));
    return reports.fetch(internalRequest('/report', { method: 'POST', body: JSON.stringify({ by: reporter.accountId, shop: shop.output }) }));
}

/** The route of shop reports */
export const SHOP_ROUTES: readonly Route<Env>[] = [
    { method: 'POST', path: '/shops', handle: reportShop },
];
