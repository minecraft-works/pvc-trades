/**
 * Collectables the game mod sees (ADR-057 section 6): `POST /collectables`
 * into the history Worker's D1. It counts against the map art requests'
 * limit (30 a minute per account and IP address), as the mod paces both together.
 *
 * @module workers/sync/routes/collectables
 */

import * as v from 'valibot';

import { CollectablesReportSchema } from '../../../src/contracts/collectables.js';
import { SYNC_LIMITS } from '../../../src/contracts/limits.js';
import { error } from '../../shared/http.js';
import type { Route } from '../../shared/router.js';
import { storeCollectables } from '../collectables.js';
import type { Env } from '../env.js';
import { emptyResponse, jsonResponse, readJson } from '../http.js';
import { trustedAccounts } from '../shop-reports.js';
import { gameReporter } from './callers.js';

/**
 * `POST /collectables`: the server's items a game mod saw
 * @param request - Request with a mod's token and the items
 * @param env - Bindings
 * @returns 204 published, 202 pending; 400 for an invalid report or one without the server's items;
 * 503 without the database; 401, 403 or 429 as every game report
 */
async function reportCollectables(request: Request, env: Env): Promise<Response> {
    if (!env.HISTORY_DB) { return error(503, 'unavailable'); }
    const reporter = await gameReporter(request, env, { kind: 'map-art', limiter: env.MAP_ART_LIMITER });
    if (reporter instanceof Response) { return reporter; }
    const body = await readJson(request, SYNC_LIMITS.MAX_COLLECTABLES_BYTES);
    const parsed = v.safeParse(CollectablesReportSchema, body?.value);
    if (!parsed.success) { return error(400, 'invalid'); }
    const outcome = await storeCollectables(env.HISTORY_DB, { report: parsed.output, by: reporter.accountId, trusted: trustedAccounts(env), now: Date.now() });
    if (outcome === 'invalid') { return error(400, 'invalid'); }
    return outcome === 'pending' ? jsonResponse(202, { status: 'pending' }) : emptyResponse(204);
}

/** The collectables routes */
export const COLLECTABLES_ROUTES: readonly Route<Env>[] = [
    { method: 'POST', path: '/collectables', handle: reportCollectables },
];
