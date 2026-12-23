import * as v from 'valibot';
import { describe, expect, test } from 'vitest';

import { SHOP_DEALS_VERSION, ShopDealsSchema } from './shop-deals.js';

const OFFER = { item: 'Elytra', type: 'ELYTRA', amount: 1, costs: [{ name: 'Diamond', amount: 32 }] };
const SHOP = { x: -356, y: 99, z: 54, world: 'overworld', offers: [OFFER] };

const accepts = (deals: unknown): boolean => v.safeParse(ShopDealsSchema, deals).success;
const withOffer = (offer: unknown): unknown => ({ v: SHOP_DEALS_VERSION, at: 1, shops: [{ ...SHOP, offers: [offer] }] });

describe('ShopDealsSchema', () => {
    test('the document before the first snapshot is valid', () => {
        expect(accepts({ v: SHOP_DEALS_VERSION, at: 0, shops: [] })).toBe(true);
    });

    test('a document of another version is not', () => {
        expect(accepts({ v: SHOP_DEALS_VERSION + 1, at: 0, shops: [] })).toBe(false);
    });

    test('a shop lists at least one offer, at whole blocks of a known world', () => {
        expect(accepts({ v: SHOP_DEALS_VERSION, at: 1, shops: [{ ...SHOP, offers: [] }] })).toBe(false);
        expect(accepts({ v: SHOP_DEALS_VERSION, at: 1, shops: [{ ...SHOP, x: 0.5 }] })).toBe(false);
        expect(accepts({ v: SHOP_DEALS_VERSION, at: 1, shops: [{ ...SHOP, world: 'world' }] })).toBe(false);
    });

    test('an offer costs one or two items; stock, Deal %, good and estimate are optional', () => {
        expect(accepts(withOffer({ ...OFFER, name: 'Wings', stock: 3, deal: -18.5, good: true, estimate: true }))).toBe(true);
        expect(accepts(withOffer({ ...OFFER, costs: [] }))).toBe(false);
        expect(accepts(withOffer({ ...OFFER, costs: [...OFFER.costs, ...OFFER.costs, ...OFFER.costs] }))).toBe(false);
        expect(accepts(withOffer({ ...OFFER, estimate: false }))).toBe(false);
        expect(accepts(withOffer({ ...OFFER, name: '' }))).toBe(false);
    });

    test('the closed shops are optional places at whole blocks of a known world', () => {
        const place = { x: 3, y: 64, z: -9, world: 'the_nether' };
        expect(accepts({ v: SHOP_DEALS_VERSION, at: 1, shops: [], closed: [place] })).toBe(true);
        expect(accepts({ v: SHOP_DEALS_VERSION, at: 1, shops: [], closed: [{ ...place, x: 0.5 }] })).toBe(false);
        expect(accepts({ v: SHOP_DEALS_VERSION, at: 1, shops: [], closed: [{ ...place, world: 'world' }] })).toBe(false);
    });

    test('a reader of version 1 ignores fields it doesn\'t know', () => {
        const parsed = v.safeParse(ShopDealsSchema, withOffer({ ...OFFER, colour: 'gold' }));
        const offer = parsed.success ? parsed.output.shops[0]?.offers[0] : undefined;
        expect(offer).toBeDefined();
        expect(offer).not.toHaveProperty('colour');
    });
});
