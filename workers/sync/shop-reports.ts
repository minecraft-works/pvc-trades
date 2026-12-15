/**
 * The shops reported from the game (ADR-048): one Durable Object that keeps
 * the list in its SQLite, so reports from anywhere change it one at a time
 * (KV alone is eventually consistent, and a read-change-write there could lose
 * a report). It publishes the list to the admin shops' KV namespace, where the
 * shops Worker reads it, at most once every {@link PUBLISH_INTERVAL_MS}: an
 * alarm publishes what came in since, which keeps KV writes within the Free
 * plan's 1,000 a day. A failed write is tried again later; nothing is lost.
 *
 * Only the accounts in the `TRUSTED_SHOP_REPORTERS` secret (comma-separated
 * account ids) publish. Anyone else's report waits as pending: never shown,
 * kept apart so it can't push out or replace a published shop, and published
 * once its account is trusted (with the next report). The object keeps who
 * reported each stored shop and publishes only those of accounts still
 * trusted, so taking an account off the secret unpublishes its shops (at the
 * next report, or the daily check; ADR-048 section 5). A shop stored before
 * reporters were kept has none: it goes {@link UNATTRIBUTED_TTL_MS} after its
 * last report unless a trusted account reports it again. Only the sync Worker
 * reaches this object.
 *
 * @module workers/sync/shop-reports
 */

import * as v from 'valibot';

import { type ReportedShop, ReportedShopSchema } from '../../src/contracts/reported-shops.js';
import { isAccountId } from '../../src/contracts/sync-tokens.js';
import { error } from '../shared/http.js';
import type { KvStore } from '../shops/kv-store.js';
import { addReportedShop, type StoredReportedShop, writeReportedShops } from '../shops/reported-shops.js';
import { emptyResponse, jsonResponse, readJson } from './http.js';
import type { DurableObjectState, DurableObjectStorage } from './runtime.js';
import { toText } from './sql-rows.js';

/** The name of the one object */
export const SHOP_REPORTS_NAME = 'shops';

/** Least time between two writes of the list to KV: at most 288 a day */
export const PUBLISH_INTERVAL_MS = 5 * 60_000;

/** Most pending reports kept; the oldest go first */
export const MAX_PENDING_REPORTS = 50;

/** A pending report is dropped after this long */
const PENDING_TTL_MS = 30 * 24 * 3_600_000;

/** After a publish, the object checks this often whether the trusted accounts changed */
export const TRUST_CHECK_INTERVAL_MS = 24 * 3_600_000;

/**
 * A shop without a recorded reporter (stored before reporters were kept) is
 * dropped this long after its last report, unless a trusted account reports
 * it again: it can't be rolled back by account (ADR-048 section 5)
 */
export const UNATTRIBUTED_TTL_MS = 14 * 24 * 3_600_000;

const SCHEMAS = [
    'CREATE TABLE IF NOT EXISTS reports (id INTEGER PRIMARY KEY CHECK (id = 1), shops TEXT NOT NULL, published INTEGER NOT NULL, dirty INTEGER NOT NULL)',
    'CREATE TABLE IF NOT EXISTS pending (account TEXT NOT NULL, place TEXT NOT NULL, shop TEXT NOT NULL, at INTEGER NOT NULL, PRIMARY KEY (account, place))',
    // Who last reported the shop stored at each place (`x,y,z,world`): only those of trusted accounts publish
    'CREATE TABLE IF NOT EXISTS reporter (place TEXT PRIMARY KEY, account TEXT NOT NULL)',
    // `trusted`: the trusted accounts when the list was last published
    'CREATE TABLE IF NOT EXISTS meta (name TEXT PRIMARY KEY, value TEXT NOT NULL)',
];

const StoredShopsSchema = v.array(v.object({ ...ReportedShopSchema.entries, at: v.pipe(v.number(), v.safeInteger(), v.minValue(0)) }));

/** What the Worker sends: the reporting account and its shop */
const ReportRequestSchema = v.object({ by: v.pipe(v.string(), v.check(isAccountId)), shop: ReportedShopSchema });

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
 * The trusted accounts
 * @param env - The Worker's bindings
 * @returns Account ids of `TRUSTED_SHOP_REPORTERS`; none when unset
 */
export function trustedAccounts(env: unknown): ReadonlySet<string> {
    const value: unknown = typeof env === 'object' && env !== null ? Reflect.get(env, 'TRUSTED_SHOP_REPORTERS') : undefined;
    if (typeof value !== 'string') { return new Set(); }
    return new Set(value.split(',').map(id => id.trim()).filter(id => isAccountId(id)));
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

/**
 * A pending report's shop
 * @param json - The `shop` column
 * @returns The shop, or undefined when it is not valid
 */
function parseShop(json: string): ReportedShop | undefined {
    try {
        const parsed = v.safeParse(ReportedShopSchema, JSON.parse(json));
        return parsed.success ? parsed.output : undefined;
    } catch {
        return undefined;
    }
}

/**
 * Where a shop is, as the reporter and pending tables key it
 * @param shop - A reported shop
 * @returns `x,y,z,world`
 */
function placeOf(shop: ReportedShop): string {
    return `${String(shop.x)},${String(shop.y)},${String(shop.z)},${shop.world}`;
}

/**
 * The trusted accounts as one text, to notice when the list changed since a publish
 * @param trusted - Trusted accounts
 * @returns Their ids, sorted and comma-separated
 */
function trustKey(trusted: ReadonlySet<string>): string {
    return [...trusted].toSorted((a, b) => a.localeCompare(b)).join(',');
}

/** The shop reports' Durable Object */
export class ShopReports {
    readonly #storage: DurableObjectStorage;
    readonly #kv: KvStore | undefined;
    readonly #trusted: ReadonlySet<string>;

    /**
     * Open the object's SQL storage
     * @param state - The object's state
     * @param env - The Worker's bindings: `ADMIN_SHOPS_KV` is where the list is published,
     * `TRUSTED_SHOP_REPORTERS` the accounts that publish
     */
    constructor(state: DurableObjectState, env: unknown) {
        this.#storage = state.storage;
        const kv: unknown = typeof env === 'object' && env !== null ? Reflect.get(env, 'ADMIN_SHOPS_KV') : undefined;
        this.#kv = isKvStore(kv) ? kv : undefined;
        this.#trusted = trustedAccounts(env);
        for (const schema of SCHEMAS) { this.#storage.sql.exec(schema); }
    }

    /**
     * Take in a report
     * @param request - `POST /report` with `{ by, shop }` (the shop validated by the Worker)
     * @returns 204 when it is (or will be) published, 202 `{ status: "pending" }` from an account not trusted
     */
    async fetch(request: Request): Promise<Response> {
        const { pathname } = new URL(request.url);
        if (request.method !== 'POST' || pathname !== '/report') { return error(404, 'not-found'); }
        const body = await readJson(request);
        const report = v.safeParse(ReportRequestSchema, body?.value);
        if (!report.success) { return error(400, 'invalid'); }
        const now = Date.now();
        const { by, shop } = report.output;
        // Each runs, in this order: what changed the list without this report
        const updated = [this.#promoteTrusted(now), this.#markIfTrustChanged(), this.#dropUnattributed(now)].includes(true);
        if (!this.#trusted.has(by)) {
            this.#keepPending(by, shop, now);
            if (updated) { await this.#schedule(now); }
            return jsonResponse(202, { status: 'pending' });
        }
        const changed = this.#add([{ by, shop }], now);
        if (changed || updated) { await this.#schedule(now); }
        return emptyResponse(204);
    }

    /**
     * Publish what came in since the last write, what a change of the trusted accounts changed and
     * the shops without a reporter that expired; then check again daily (a new secret starts a new
     * version, but nothing wakes this object)
     */
    async alarm(): Promise<void> {
        const now = Date.now();
        this.#markIfTrustChanged();
        this.#dropUnattributed(now);
        await this.#publish(now);
        if (!this.#read().dirty) { await this.#storage.setAlarm(now + TRUST_CHECK_INTERVAL_MS); }
    }

    /**
     * Publish now when the last write is long enough ago, else when it is
     * @param now - Current time (ms since the epoch)
     */
    async #schedule(now: number): Promise<void> {
        const { published } = this.#read();
        if (now - published >= PUBLISH_INTERVAL_MS) {
            await this.#publish(now);
        } else {
            await this.#storage.setAlarm(published + PUBLISH_INTERVAL_MS);
        }
    }

    /**
     * Add trusted reports to the list and note who sent each, so a shop can be unpublished by its account
     * @param reports - The reports and their accounts, oldest first
     * @param now - Current time (ms since the epoch)
     * @returns True when the list changed
     */
    #add(reports: readonly { readonly by: string; readonly shop: ReportedShop }[], now: number): boolean {
        const stored = this.#read();
        let { shops } = stored;
        let changed = false;
        for (const { by, shop } of reports) {
            const added = addReportedShop(shops, shop, now);
            if (!added.changed) {
                // A repeat of the stored shop, at its very place: it adopts a shop stored without a reporter
                this.#storage.sql.exec('INSERT OR IGNORE INTO reporter (place, account) VALUES (?, ?)', placeOf(shop), by);
                continue;
            }
            ({ shops } = added);
            changed = true;
            this.#storage.sql.exec('INSERT OR REPLACE INTO reporter (place, account) VALUES (?, ?)', placeOf(shop), by);
        }
        if (!changed) { return false; }
        this.#save({ ...stored, shops, dirty: true });
        const places = JSON.stringify(shops.map(shop => placeOf(shop)));
        this.#storage.sql.exec('DELETE FROM reporter WHERE place NOT IN (SELECT value FROM json_each(?))', places);
        return true;
    }

    /**
     * Keep a report of an account that is not trusted: one per account and place, the newest stay
     * @param by - Reporting account
     * @param shop - The shop
     * @param now - Current time (ms since the epoch)
     */
    #keepPending(by: string, shop: ReportedShop, now: number): void {
        this.#storage.sql.exec('INSERT OR REPLACE INTO pending (account, place, shop, at) VALUES (?, ?, ?, ?)', by, placeOf(shop), JSON.stringify(shop), now);
        this.#storage.sql.exec('DELETE FROM pending WHERE at <= ?', now - PENDING_TTL_MS);
        this.#storage.sql.exec(
            'DELETE FROM pending WHERE rowid NOT IN (SELECT rowid FROM pending ORDER BY at DESC LIMIT ?)',
            MAX_PENDING_REPORTS,
        );
    }

    /**
     * Move the pending reports of accounts trusted since into the list
     * @param now - Current time (ms since the epoch)
     * @returns True when the list changed
     */
    #promoteTrusted(now: number): boolean {
        if (this.#trusted.size === 0) { return false; }
        const pending = this.#storage.sql.exec('SELECT account, place, shop, at FROM pending ORDER BY at').toArray();
        const rows = pending.flatMap(({ account, place, shop, at }) => (
            typeof account === 'string' && typeof place === 'string' && typeof shop === 'string' && this.#trusted.has(account)
                ? [{ account, place, shop, at: Number(at) }]
                : []
        ));
        if (rows.length === 0) { return false; }
        const promoted = rows.flatMap((row) => {
            this.#storage.sql.exec('DELETE FROM pending WHERE account = ? AND place = ?', row.account, row.place);
            const shop = parseShop(row.shop);
            return shop && now - row.at < PENDING_TTL_MS ? [{ shop, by: row.account }] : [];
        });
        this.#add(promoted, now);
        return true;
    }

    /**
     * Mark the list for publishing when the trusted accounts changed in a way that matters: an account
     * that reported a stored shop was taken off the list (its shops come off the website) or put back
     * @returns True when it did
     */
    #markIfTrustChanged(): boolean {
        const key = trustKey(this.#trusted);
        const stored = this.#storage.sql.exec("SELECT value FROM meta WHERE name = 'trusted'").toArray()[0]?.['value'];
        if (stored === key) { return false; }
        this.#storage.sql.exec("INSERT OR REPLACE INTO meta (name, value) VALUES ('trusted', ?)", key);
        const before = new Set(typeof stored === 'string' ? stored.split(',') : []);
        const rows = this.#storage.sql.exec('SELECT DISTINCT account FROM reporter').toArray();
        const reporters = rows.map(row => toText(row['account']));
        if (!reporters.some(account => before.has(account) !== this.#trusted.has(account))) { return false; }
        const reports = this.#read();
        this.#save({ ...reports, dirty: true });
        return true;
    }

    /**
     * Drop the shops stored before reporters were kept once {@link UNATTRIBUTED_TTL_MS} passed since
     * their last report: they can't be picked by account, so they mustn't outlive a rollback for long
     * @param now - Current time (ms since the epoch)
     * @returns True when the list changed
     */
    #dropUnattributed(now: number): boolean {
        const reports = this.#read();
        const reporters = this.#reporters();
        const shops = reports.shops.filter(shop => reporters.has(placeOf(shop)) || now - shop.at < UNATTRIBUTED_TTL_MS);
        if (shops.length === reports.shops.length) { return false; }
        this.#save({ ...reports, shops, dirty: true });
        return true;
    }

    /**
     * Who last reported each stored shop
     * @returns Account by place (`x,y,z,world`)
     */
    #reporters(): Map<string, string> {
        const rows = this.#storage.sql.exec('SELECT place, account FROM reporter').toArray();
        return new Map(rows.map(row => [toText(row['place']), toText(row['account'])]));
    }

    /**
     * The shops to publish: those whose reporter is still trusted, and those stored before
     * reporters were kept (they can't be picked by account; {@link UNATTRIBUTED_TTL_MS} drops them)
     * @param shops - Every stored shop
     * @returns The shops to publish
     */
    #publishable(shops: readonly StoredReportedShop[]): StoredReportedShop[] {
        const reporters = this.#reporters();
        return shops.filter((shop) => {
            const by = reporters.get(placeOf(shop));
            return by === undefined || this.#trusted.has(by);
        });
    }

    /**
     * Write the list to KV when it changed; on failure try again later. Afterwards a daily alarm
     * checks whether the trusted accounts changed, so untrusting one unpublishes its shops within a day
     * @param now - Current time (ms since the epoch)
     */
    async #publish(now: number): Promise<void> {
        const reports = this.#read();
        if (!reports.dirty || !this.#kv) { return; }
        try {
            await writeReportedShops(this.#kv, this.#publishable(reports.shops));
            this.#save({ ...reports, published: now, dirty: false });
            await this.#storage.setAlarm(now + TRUST_CHECK_INTERVAL_MS);
        } catch (error_) {
            console.warn('Publishing the reported shops failed, trying again later:', error_);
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
