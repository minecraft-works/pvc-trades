/**
 * Offers described in a step ("32 Golden carrot for 1 Emerald block") and
 * their quantities in the cart, as the cart store saves it
 */
import type { Page } from '@playwright/test';

import { STORAGE_KEYS } from '../../../src/constants/storage-keys';

/** An offer described as "32 Golden carrot for 1 Emerald block" */
export interface Offer {
    readonly amount: number;
    readonly item: string;
    readonly cost: number;
    readonly currency: string;
}

/**
 * Read an offer description
 * @param description - "<amount> <item> for <cost> <currency>"
 * @returns The offer
 */
export function parseOffer(description: string): Offer {
    const match = /^(?<amount>\d+) (?<item>.+) for (?<cost>\d+) (?<currency>.+)$/.exec(description);
    if (!match?.groups) { throw new Error(`Cannot read the offer "${description}"`); }
    const { amount = '', item = '', cost = '', currency = '' } = match.groups;
    return { item, currency, amount: Number(amount), cost: Number(cost) };
}

/** A cart entry as the cart store saves it */
interface StoredCartItem {
    readonly trade: { readonly resultAmount: number; readonly resultName: string; readonly costName: string; readonly item1: { readonly amount: number } };
    readonly quantity: number;
}

/**
 * The cart quantity of an offer, as saved
 * @param page - Page
 * @param offer - The offer
 * @returns Its quantity, or undefined when it is not in the cart
 */
export async function cartQuantity(page: Page, offer: Offer): Promise<number | undefined> {
    const items = await page.evaluate((cartKey) => JSON.parse(localStorage.getItem(cartKey) ?? '[]') as StoredCartItem[], STORAGE_KEYS.CART);
    return items.find(({ trade }) => trade.resultAmount === offer.amount && trade.resultName === offer.item
        && trade.item1.amount === offer.cost && trade.costName === offer.currency)?.quantity;
}
