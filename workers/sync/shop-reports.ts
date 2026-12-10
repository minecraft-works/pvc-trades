/**
 * The shops reported from the game (ADR-048): one Durable Object that keeps
 * the list in its SQLite, so reports from anywhere change it one at a time
 * (KV alone is eventually consistent, and a read-change-write there could lose
 * a report). It publishes the list to the admin shops' KV namespace, where the
 * shops Worker reads it, at most once every {@link PUBLISH_INTERVAL_MS}: an
 * alarm publishes what came in since, which keeps KV writes within the Free
 * plan's 1,000 a day. A failed write is tried again later; nothing is lost.
 * Only the sync Worker reaches it.
 *
 * @module workers/sync/shop-reports
 */

import * as v from 'valibot';

import { ReportedShopSchema } from '../../src/sync/sync-protocol.js';
import type { KvStore } from '../shops/kv-store.js';
import { addReportedShop, type StoredReportedShop, writeReportedShops } from '../shops/reported-shops.js';
import { emptyResponse, errorResponse, readJson } from './http.js';
import type { DurableObjectState, DurableObjectStorage } from './runtime.js';

/** The name of the one object */
export const SHOP_REPORTS_NAME = 'shops';

/** Least time between two writes of the list to KV: at most 288 a day */
export const PUBLISH_INTERVAL_MS = 5 * 60_000;

const SCHEMA = 'CREATE TABLE IF NOT EXISTS reports (id INTEGER PRIMARY KEY CHECK (id = 1), shops TEXT NOT NULL, published INTEGER NOT NULL, dirty INTEGER NOT NULL)';

const StoredShopsSchema = v.array(v.object({ ...ReportedShopSchema.entries, at: v.pipe(v.number(), v.safeInteger(), v.minValue(0)) }));

/** The list, when it was last published (ms), and whether it changed since */
interface Reports {
    readonly shops: StoredReportedShop[];
    readonly published: number;
    readonly dirty: boolean;
}

/**
 * Whether a binding is a KV namespace
 * @param value - Binding
 * @returns True when it has `get` and `put`
 */
function isKvStore(value: unknown): value is KvStore {
    return typeof value === 'object' && value !== null
        && typeof Reflect.get(value, 'get') === 'function'
        && typeof Reflect.get(value, 'put') === 'function';
}

/**
 * The stored list
 * @param json - The `shops` column
 * @returns The shops; none when it is not valid
 */
function parseShops(json: string): StoredReportedShop[] {
    try {
        const parsed = v.safeParse(StoredShopsSchema, JSON.parse(json));
        return parsed.success ? parsed.output : [];
    } catch {
        return [];
    }
}

/** The shop reports' Durable Object */
export class ShopReports {
    readonly #storage: DurableObjectStorage;
    readonly #kv: KvStore | undefined;

    /**
     * Open the object's SQL storage
     * @param state - The object's state
     * @param env - The Worker's bindings: `ADMIN_SHOPS_KV` is where the list is published
     */
    constructor(state: DurableObjectState, env: unknown) {
        this.#storage = state.storage;
        const kv: unknown = typeof env === 'object' && env !== null ? Reflect.get(env, 'ADMIN_SHOPS_KV') : undefined;
        this.#kv = isKvStore(kv) ? kv : undefined;
        this.#storage.sql.exec(SCHEMA);
    }

    /**
     * Take in a report
     * @param request - `POST /report` with the shop (validated by the Worker)
     * @returns 204, also when it is only published later
     */
    async fetch(request: Request): Promise<Response> {
        const { pathname } = new URL(request.url);
        if (request.method !== 'POST' || pathname !== '/report') { return errorResponse(404, 'not-found'); }
        const body = await readJson(request);
        const shop = v.safeParse(ReportedShopSchema, body?.value);
        if (!shop.success) { return errorResponse(400, 'invalid'); }
        const now = Date.now();
        const reports = this.#read();
        const { shops, changed } = addReportedShop(reports.shops, shop.output, now);
        if (!changed) { return emptyResponse(204); }
        this.#save({ shops, published: reports.published, dirty: true });
        if (now - reports.published >= PUBLISH_INTERVAL_MS) {
            await this.#publish(now);
        } else {
            await this.#storage.setAlarm(reports.published + PUBLISH_INTERVAL_MS);
        }
        return emptyResponse(204);
    }

    /** Publish what came in since the last write */
    async alarm(): Promise<void> {
        await this.#publish(Date.now());
    }

    /**
     * Write the list to KV when it changed; on failure try again later
     * @param now - Current time (ms since the epoch)
     */
    async #publish(now: number): Promise<void> {
        const reports = this.#read();
        if (!reports.dirty || !this.#kv) { return; }
        try {
            await writeReportedShops(this.#kv, reports.shops);
            this.#save({ ...reports, published: now, dirty: false });
        } catch (error) {
            console.warn('Publishing the reported shops failed, trying again later:', error);
            await this.#storage.setAlarm(now + PUBLISH_INTERVAL_MS);
        }
    }

    #read(): Reports {
        const row = this.#storage.sql.exec('SELECT shops, published, dirty FROM reports WHERE id = 1').toArray()[0];
        const json = row?.['shops'];
        if (!row || typeof json !== 'string') { return { shops: [], published: 0, dirty: false }; }
        return { shops: parseShops(json), published: Number(row['published']), dirty: Number(row['dirty']) === 1 };
    }

    #save(reports: Reports): void {
        this.#storage.sql.exec(
            'INSERT OR REPLACE INTO reports (id, shops, published, dirty) VALUES (1, ?, ?, ?)',
            JSON.stringify(reports.shops), reports.published, reports.dirty ? 1 : 0,
        );
    }
}
