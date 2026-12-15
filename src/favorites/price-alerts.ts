/**
 * Watchlist price drop alerts (ADR-035): the cheapest offer of each watched
 * item per currency, which of those dropped since earlier checks, and the
 * text that announces them. Pure: no DOM, no storage.
 *
 * @module favorites/price-alerts
 */

import * as v from 'valibot';

import { ALERTS } from '../constants/thresholds.js';
import { isAbsoluteUrl } from '../guards.js';
import { getRealStock } from '../search/shop-filter.js';
import type { AlertPriceState, ReferencePrice } from '../stores/alert-price-store.js';
import type { Trade } from '../types.js';
import type { BlockConversions } from '../valuation/block-conversions.js';
import { getPairKey, getPairPrice, toBaseUnit } from '../valuation/item-identity.js';
import type { FavoriteItem } from './favorite-item.js';

/** Allowance for floating-point prices computed from lot sizes, e.g. 11 / 3 * 3 */
const PRICE_EPSILON = 1e-9;

/** The cheapest in-stock offer of a watched item in one currency */
export interface CheapestOffer {
    /** Pair key (`getPairKey()`): the item and currency, lowercase */
    readonly key: string;
    /** Item name as shown in the trade list */
    readonly itemName: string;
    /** Price per unit of the watched item (per block for a block), in base units of `currency` */
    readonly price: number;
    /** Currency's valuation name, e.g. 'Diamond' */
    readonly currency: string;
    readonly shopName?: string | undefined;
    readonly owner?: string | undefined;
    readonly x: number;
    readonly z: number;
    readonly world: string;
}

/** A cheapest offer that dropped below its reference price */
export interface PriceDrop extends CheapestOffer {
    /** The reference price it dropped from */
    readonly previousPrice: number;
    /** How much cheaper, in percent of the previous price */
    readonly dropPercent: number;
}

/**
 * Whether a watched item raises drop alerts: on unless turned off
 * @param favorite - The watched item
 * @returns True if its offers are checked
 */
export function isAlerting(favorite: FavoriteItem): boolean {
    return favorite.alert !== false;
}

/**
 * A trade as a candidate cheapest offer
 * @param trade - Trade selling a watched item
 * @param blockConversions - Block conversions (valuation settings)
 * @returns The offer, or undefined when sold out, its chest is full (ADR-038) or without a price per unit
 */
function toOffer(trade: Readonly<Trade>, blockConversions: Readonly<BlockConversions>): CheapestOffer | undefined {
    const stock = getRealStock(trade);
    // Two-item costs and mixed shulker boxes have no price per unit
    const pair = getPairPrice(trade, blockConversions);
    // A renamed item (dirt named "Diamond") is not the watched item, whatever its name
    if (!pair || trade.chestFull === true || (stock !== undefined && stock <= 0) || trade.resultTypeName !== undefined) { return undefined; }
    return {
        key: getPairKey(trade.resultName, pair.costName),
        itemName: trade.resultName,
        // The pair counts the item in base units: a Diamond block (or a box of them) is priced per block
        price: pair.price * toBaseUnit(trade.resultName, 1, blockConversions).amount,
        currency: pair.costName,
        shopName: trade.shopName,
        owner: trade.shopOwner,
        x: trade.x,
        z: trade.z,
        world: trade.world,
    };
}

/**
 * The cheapest in-stock offer of each watched item with alerts on, per
 * currency (admin shops are always in stock). A tie goes to the first trade.
 * @param trades - All trades
 * @param favorites - The watchlist
 * @param blockConversions - Block conversions (valuation settings)
 * @param isHidden - Trades in shops the player hid (ADR-042), which never alert
 * @returns One offer per item and currency
 *
 * @example
 * findCheapestOffers(trades, [{ itemName: 'elytra', addedAt: 1 }], blockConversions);
 * // [{ key: 'elytra|diamond', price: 11, currency: 'Diamond', shopName: 'Sky Shop', … }]
 */
export function findCheapestOffers(
    trades: readonly Trade[],
    favorites: readonly FavoriteItem[],
    blockConversions: Readonly<BlockConversions>,
    isHidden: (trade: Trade) => boolean = () => false,
): CheapestOffer[] {
    const watched = new Set(favorites.filter(favorite => isAlerting(favorite)).map(favorite => favorite.itemName));
    const cheapest = new Map<string, CheapestOffer>();
    if (watched.size === 0) { return []; }
    for (const trade of trades) {
        const offer = watched.has(trade.resultName.toLowerCase()) && !isHidden(trade) ? toOffer(trade, blockConversions) : undefined;
        const best = offer && cheapest.get(offer.key);
        if (offer && (!best || offer.price < best.price - PRICE_EPSILON)) { cheapest.set(offer.key, offer); }
    }
    return [...cheapest.values()];
}

/**
 * The reference price after one check, and the drop to announce, if any
 * @param offer - Current cheapest offer
 * @param reference - Its reference price so far
 * @param now - Current time (ms)
 * @returns The next reference price and the drop
 */
function compareWithReference(offer: CheapestOffer, reference: ReferencePrice | undefined, now: number): { next: ReferencePrice; drop?: PriceDrop } {
    const current = { price: offer.price, seenAt: now };
    if (!reference) { return { next: current }; }
    const dropPercent = (reference.price - offer.price) / reference.price * 100;
    if (dropPercent >= ALERTS.MIN_DROP_PCT - PRICE_EPSILON) {
        return { next: current, drop: { ...offer, previousPrice: reference.price, dropPercent } };
    }
    // At or a little below the reference: it still holds (several small dips add up to an alert)
    if (offer.price <= reference.price + PRICE_EPSILON) { return { next: { price: reference.price, seenAt: now } }; }
    // Dearer: keep the lower reference for a while, so a sell-out and restock does not alert
    return { next: now - reference.seenAt >= ALERTS.REBASE_MS ? current : reference };
}

/**
 * Pick the drops to announce. Each item and currency has a reference price:
 * the lowest cheapest price seen. An offer at least `ALERTS.MIN_DROP_PCT`
 * below it is a drop and becomes the new reference. A dearer cheapest offer
 * replaces the reference only after `ALERTS.REBASE_MS` without any offer at
 * that price, so a sell-out and restock stays quiet. The first price seen for
 * a pair (a newly watched item) only sets its reference. A pair without
 * offers is forgotten after `ALERTS.REBASE_MS`.
 * @param offers - Current cheapest offers
 * @param previous - Reference prices of earlier checks
 * @param now - Current time (ms)
 * @returns Drops to announce, biggest first, and the state to keep
 *
 * @example
 * selectPriceDrops([elytraAt11], { prices: new Map([['elytra|diamond', { price: 13, seenAt }]]) }, now).drops
 * // [{ itemName: 'Elytra', price: 11, previousPrice: 13, dropPercent: 15.38…, … }]
 */
export function selectPriceDrops(
    offers: readonly CheapestOffer[],
    previous: AlertPriceState,
    now: number
): { drops: PriceDrop[]; next: AlertPriceState } {
    const drops: PriceDrop[] = [];
    const prices = new Map<string, ReferencePrice>();
    for (const offer of offers) {
        const { next, drop } = compareWithReference(offer, previous.prices.get(offer.key), now);
        prices.set(offer.key, next);
        if (drop) { drops.push(drop); }
    }
    for (const [key, reference] of previous.prices) {
        if (!prices.has(key) && now - reference.seenAt < ALERTS.REBASE_MS) { prices.set(key, reference); }
    }
    drops.sort((a, b) => b.dropPercent - a.dropPercent);
    return { drops, next: { checkedAt: now, prices } };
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
export function truncate(text: string): string {
    return text.length > ALERTS.MAX_TEXT_CHARS ? `${text.slice(0, ALERTS.MAX_TEXT_CHARS - 1)}…` : text;
}

/** How a check's drops are announced */
export interface AlertText {
    /** Toast text */
    readonly message: string;
    /** System notification title and body */
    readonly title: string;
    readonly body: string;
}

/**
 * Describe where a drop is and what it costs now
 * @param drop - The drop
 * @returns e.g. 'from 13 to 11 Diamond at Sky Shop'
 */
function describeChange(drop: PriceDrop): string {
    const place = drop.shopName ?? (drop.owner ? `${drop.owner}'s shop` : `${drop.x}, ${drop.z}`);
    return `from ${formatAlertPrice(drop.previousPrice)} to ${formatAlertPrice(drop.price)} ${drop.currency} at ${place}`;
}

/**
 * The text announcing a check's drops: one in full, several as a count
 * @param drops - Drops (at least one)
 * @returns Toast message and notification title/body, each at most `ALERTS.MAX_TEXT_CHARS` long
 *
 * @example
 * describeDrops([elytraFrom13To11]).message // '🔔 Elytra dropped 15% from 13 to 11 Diamond at Sky Shop'
 * describeDrops([a, b, c]).message          // '🔔 3 watchlist price drops'
 */
export function describeDrops(drops: readonly PriceDrop[]): AlertText {
    const [only] = drops;
    if (drops.length === 1 && only) {
        const headline = `${only.itemName} dropped ${String(Math.round(only.dropPercent))}%`;
        const change = describeChange(only);
        return {
            message: truncate(`🔔 ${headline} ${change}`),
            title: truncate(headline),
            body: truncate(`${change.charAt(0).toUpperCase()}${change.slice(1)}`),
        };
    }
    const names = [...new Set(drops.map(drop => drop.itemName))].join(', ');
    return {
        message: truncate(`🔔 ${drops.length} watchlist price drops`),
        title: truncate(`${drops.length} watchlist price drops`),
        body: truncate(names),
    };
}

const OpenSearchMessageSchema = v.object({ type: v.string(), url: v.string() });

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
    const message = v.safeParse(OpenSearchMessageSchema, data);
    if (!message.success || message.output.type !== 'open-search' || !isAbsoluteUrl(message.output.url)) { return undefined; }
    const url = new URL(message.output.url);
    return url.origin === app.origin && url.pathname.startsWith(app.basePath) ? url.href : undefined;
}
