/**
 * Watchlist price alerts (ADR-030): which offers match a watched item's
 * target price or deal threshold, which of those are new since the last
 * check, and the text that announces them. Pure: no DOM, no storage.
 *
 * @module favorites/price-alerts
 */

import { z } from 'zod/mini';

import { ALERTS } from '../constants.js';
import { isEstimate } from '../search/deviation.js';
import { getRealStock } from '../search/shop-filter.js';
import type { AlertSeenState } from '../stores/alert-seen-store.js';
import { getTradeKey } from '../trade-key.js';
import type { DeviationResult, FavoriteItem, Trade } from '../types.js';
import { getPairPrice, type PairLot, toBaseUnit } from '../valuation/item-identity.js';

/** Allowance for floating-point prices computed from lot sizes, e.g. 11 / 3 * 3 */
const PRICE_EPSILON = 1e-9;

/** An offer that matches a watched item's alert */
export interface AlertMatch {
    /** Identifies the offer and why it matched, for dedupe */
    readonly key: string;
    /** Item name as shown in the trade list */
    readonly itemName: string;
    /** 'target' = at or below the target price; 'deal' = meets the deviation threshold */
    readonly reason: 'target' | 'deal';
    /** Price per unit of the watched item (per block for a block), in base units of `currency` */
    readonly price: number;
    /** Currency's valuation name, e.g. 'Diamond' */
    readonly currency: string;
    /** Deviation from the median, when there is a same-currency judgement, e.g. '−20%' */
    readonly deviationText?: string | undefined;
    readonly shopName?: string | undefined;
    readonly owner?: string | undefined;
    readonly x: number;
    readonly z: number;
    readonly world: string;
}

/** What {@link findAlertMatches} reads */
export interface AlertMatchInput {
    readonly trades: readonly Trade[];
    readonly favorites: readonly FavoriteItem[];
    readonly getDeviation: (trade: Readonly<Trade>) => Readonly<DeviationResult> | undefined;
}

/**
 * Whether a watched item raises alerts: turned on, with a target price or a deal threshold to match
 * @param favorite - The watched item
 * @returns True if its offers are checked
 */
export function isAlerting(favorite: FavoriteItem): boolean {
    return favorite.alert === true && (favorite.targetPrice !== undefined || favorite.maxDeviation !== undefined);
}

/**
 * Why a trade matches a favorite's alert, if it does
 * @param pair - The trade's currency
 * @param price - Price per unit of the watched item, in base units of the currency
 * @param favorite - The watched item, with alerts on
 * @param deviation - The trade's same-currency deviation, if any
 * @returns The reason, or undefined
 */
function matchReason(
    pair: PairLot,
    price: number,
    favorite: FavoriteItem,
    deviation: Readonly<DeviationResult> | undefined
): AlertMatch['reason'] | undefined {
    const target = favorite.targetPrice;
    if (target?.currency.toLowerCase() === pair.costName.toLowerCase() && price <= target.amount + PRICE_EPSILON) {
        return 'target';
    }
    if (favorite.maxDeviation !== undefined && deviation && deviation.percent <= favorite.maxDeviation) {
        return 'deal';
    }
    return undefined;
}

/**
 * Whether one trade matches a watched item's alert
 * @param trade - Trade selling the watched item
 * @param favorite - The watched item, with alerts on
 * @param getDeviation - Deviation calculator
 * @returns The match, or undefined
 */
function matchTrade(
    trade: Readonly<Trade>,
    favorite: FavoriteItem,
    getDeviation: AlertMatchInput['getDeviation']
): AlertMatch | undefined {
    const stock = getRealStock(trade);
    // Two-item costs and mixed shulker boxes have no price per unit
    const pair = getPairPrice(trade);
    if (!pair || (stock !== undefined && stock <= 0)) { return undefined; }
    // The pair counts the item in base units: a Diamond block (or a box of them) is priced per block
    const price = pair.price * toBaseUnit(trade.resultName, 1).amount;
    const judged = getDeviation(trade);
    const deviation = judged && !isEstimate(judged) ? judged : undefined;
    const reason = matchReason(pair, price, favorite, deviation);
    return reason && {
        reason,
        price,
        key: `${getTradeKey(trade)}|${reason}`,
        itemName: trade.resultName,
        currency: pair.costName,
        deviationText: deviation?.text,
        shopName: trade.shopName,
        owner: trade.shopOwner,
        x: trade.x,
        z: trade.z,
        world: trade.world,
    };
}

/**
 * Offers that match the target price or deal threshold of a watched item with
 * alerts on. Only offers in stock count (admin shops always are); deal
 * thresholds use same-currency judgements only, never estimates (ADR-019).
 * Each offer matches at most once, by target price if it meets both.
 * @param input - Trades, favorites and deviation calculator
 * @returns Matches, in trade order
 *
 * @example
 * findAlertMatches({ trades, favorites: [{ itemName: 'elytra', addedAt: 1, alert: true,
 *     targetPrice: { amount: 12, currency: 'diamond' } }], getDeviation });
 * // [{ itemName: 'Elytra', reason: 'target', price: 11, currency: 'Diamond', … }]
 */
export function findAlertMatches(input: AlertMatchInput): AlertMatch[] {
    const watched = new Map(input.favorites.filter(favorite => isAlerting(favorite)).map(favorite => [favorite.itemName, favorite]));
    const matches: AlertMatch[] = [];
    if (watched.size === 0) { return matches; }
    for (const trade of input.trades) {
        const favorite = watched.get(trade.resultName.toLowerCase());
        const match = favorite && matchTrade(trade, favorite, input.getDeviation);
        if (match) { matches.push(match); }
    }
    return matches;
}

/**
 * Pick the matches to announce. A key alerts once while it keeps matching.
 * A key that stops matching is forgotten after `ALERTS.REARM_MS`, so an offer
 * that disappears and comes back later alerts again, while sold-out/restock
 * flapping does not. At most `ALERTS.MAX_SEEN` keys are kept, newest first.
 * @param matches - Current matches
 * @param previous - What earlier checks announced
 * @param now - Current time (ms)
 * @returns Matches to announce and the state to keep
 */
export function selectNewAlerts(
    matches: readonly AlertMatch[],
    previous: AlertSeenState,
    now: number
): { fresh: AlertMatch[]; next: AlertSeenState } {
    const fresh: AlertMatch[] = [];
    const seen = new Map<string, number>();
    for (const match of matches) {
        if (seen.has(match.key)) { continue; }
        const lastMatched = previous.seen.get(match.key);
        // Not matching at the last check and long enough ago: it went away and came back
        const cameBack = lastMatched !== undefined && lastMatched !== previous.checkedAt && now - lastMatched >= ALERTS.REARM_MS;
        if (lastMatched === undefined || cameBack) { fresh.push(match); }
        seen.set(match.key, now);
    }
    for (const [key, lastMatched] of previous.seen) {
        if (!seen.has(key) && now - lastMatched < ALERTS.REARM_MS) { seen.set(key, lastMatched); }
    }
    const kept = seen.size > ALERTS.MAX_SEEN
        ? new Map([...seen].toSorted((a, b) => b[1] - a[1]).slice(0, ALERTS.MAX_SEEN))
        : seen;
    return { fresh, next: { checkedAt: now, seen: kept } };
}

/**
 * Format a price for an alert: whole numbers as is, others to 2 decimals
 * (or 2 significant digits below 0.01)
 * @param price - Price per unit
 * @returns e.g. '11', '0.25', '0.0013'
 */
export function formatAlertPrice(price: number): string {
    const rounded = Math.round(price * 100) / 100;
    return String(rounded > 0 ? rounded : Number(price.toPrecision(2)));
}

/**
 * Shorten text to `ALERTS.MAX_TEXT_CHARS`
 * @param text - Text
 * @returns The text, cut with an ellipsis if too long
 */
function truncate(text: string): string {
    return text.length > ALERTS.MAX_TEXT_CHARS ? `${text.slice(0, ALERTS.MAX_TEXT_CHARS - 1)}…` : text;
}

/** How a check's new alerts are announced */
export interface AlertText {
    /** Toast text */
    readonly message: string;
    /** System notification title and body */
    readonly title: string;
    readonly body: string;
}

/**
 * Describe one match: price, place and deviation
 * @param match - The match
 * @returns e.g. '11 Diamond at Sky Shop (−20%)'
 */
function describeOffer(match: AlertMatch): string {
    const place = match.shopName ?? (match.owner ? `${match.owner}'s shop` : `${match.x}, ${match.z}`);
    const deviation = match.deviationText ? ` (${match.deviationText})` : '';
    return `${formatAlertPrice(match.price)} ${match.currency} at ${place}${deviation}`;
}

/**
 * The text announcing a check's new alerts: one match in full, several as a count
 * @param fresh - New matches (at least one)
 * @returns Toast message and notification title/body, each at most `ALERTS.MAX_TEXT_CHARS` long
 *
 * @example
 * describeAlerts([elytraAt11]).message // '🔔 Elytra for 11 Diamond at Sky Shop (−20%)'
 * describeAlerts([a, b, c]).message    // '🔔 3 watchlist deals'
 */
export function describeAlerts(fresh: readonly AlertMatch[]): AlertText {
    const [only] = fresh;
    if (fresh.length === 1 && only) {
        const offer = describeOffer(only);
        return {
            message: truncate(`🔔 ${only.itemName} for ${offer}`),
            title: truncate(`Price alert: ${only.itemName}`),
            body: truncate(offer),
        };
    }
    const names = [...new Set(fresh.map(match => match.itemName))].join(', ');
    return {
        message: truncate(`🔔 ${fresh.length} watchlist deals`),
        title: truncate(`${fresh.length} watchlist deals`),
        body: truncate(names),
    };
}

/**
 * Currencies a watched item is sold for, most offers first: the choices for its target price
 * @param trades - All trades
 * @param itemName - Watched item, lowercase
 * @returns Currency valuation names in lower case (as targets are stored), e.g. ['diamond', 'emerald']
 */
export function collectAlertCurrencies(trades: readonly Trade[], itemName: string): string[] {
    const counts = new Map<string, number>();
    for (const trade of trades) {
        if (trade.resultName.toLowerCase() !== itemName) { continue; }
        const currency = getPairPrice(trade)?.costName.toLowerCase();
        if (currency) { counts.set(currency, (counts.get(currency) ?? 0) + 1); }
    }
    return [...counts].toSorted((a, b) => b[1] - a[1] || a[0].localeCompare(b[0])).map(([currency]) => currency);
}

const OpenSearchMessageSchema = z.object({ type: z.string(), url: z.string() });

/**
 * The search URL in a service worker message after a notification click
 * (`{ type: 'open-search', url }`), if it is a page of this app
 * @param data - The message data (untrusted)
 * @param app - The app's origin and base path
 * @param app.origin - e.g. 'https://minecraft-works.github.io'
 * @param app.basePath - e.g. '/pvc-trades/'
 * @returns The URL to show, or undefined for other messages and other sites
 *
 * @example
 * readOpenSearchUrl({ type: 'open-search', url: 'https://a.io/app/?buy=elytra' }, { origin: 'https://a.io', basePath: '/app/' })
 * // 'https://a.io/app/?buy=elytra'
 */
export function readOpenSearchUrl(data: unknown, app: { readonly origin: string; readonly basePath: string }): string | undefined {
    const message = OpenSearchMessageSchema.safeParse(data);
    if (!message.success || message.data.type !== 'open-search' || !URL.canParse(message.data.url)) { return undefined; }
    const url = new URL(message.data.url);
    return url.origin === app.origin && url.pathname.startsWith(app.basePath) ? url.href : undefined;
}