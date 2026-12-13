import { describe, expect, test } from 'vitest';

import { decodeShare, encodeShare, type SharePayload } from './share-codec.js';
import { SHARE } from './share-limits.js';

/** The page's address on GitHub Pages, ahead of the fragment */
const PAGE_URL = 'https://minecraft-works.github.io/pvc-trades/';

/** Links stay under this, so chat apps and browsers take them whole */
const MAX_LINK_BYTES = 8 * 1024;

const OWNERS = ['Ann', 'Bob', 'Cleo_the_builder', 'Dmitri', 'Ewa'];
const GOODS = ['Elytra', 'Netherite ingot', 'Shulker box', 'Golden carrot', 'Totem of undying', 'Ender pearl'];

/**
 * A cart of the most trades a link may carry, at different shops as players fill one
 * @returns Its payload, with the longest title and an order
 */
function fullCart(): SharePayload {
    const items = Array.from({ length: SHARE.MAX_ITEMS }, (_, index): [string, number] => {
        const owner = OWNERS[index % OWNERS.length] ?? '';
        const good = GOODS[index % GOODS.length] ?? '';
        return [`${index * 137 - 4000},${64 + (index % 9)},${index * -211 + 3000},overworld,${owner},${good},Diamond|1:${index + 1}`, (index % 64) + 1];
    });
    const order = items.map((_, index) => SHARE.MAX_ITEMS - 1 - index);
    return { i: items, o: order, n: 'T'.repeat(SHARE.MAX_TITLE_CHARS) };
}

describe('share link limits', () => {
    test('the fullest cart players make fits in one link under 8 kB', async () => {
        const encoded = await encodeShare(fullCart());

        expect(encoded).toBeDefined();
        const link = `${PAGE_URL}${SHARE.FRAGMENT_PREFIX}${encoded ?? ''}`;
        expect(new TextEncoder().encode(link).length).toBeLessThan(MAX_LINK_BYTES);
        expect(await decodeShare(encoded ?? '')).toEqual(fullCart());
    });

    test('the zip-bomb guard never refuses a cart within the limits, even in three-byte characters', async () => {
        // The longest keys, title and quantities the format allows: what inflates furthest yet is valid
        const wide = '\u2728';
        const payload: SharePayload = {
            i: Array.from({ length: SHARE.MAX_ITEMS }, (_, index): [string, number] => [`${index}${wide.repeat(SHARE.MAX_KEY_CHARS - String(index).length)}`, SHARE.MAX_QUANTITY]),
            n: wide.repeat(SHARE.MAX_TITLE_CHARS),
        };
        expect(new TextEncoder().encode(JSON.stringify(payload)).length).toBeLessThan(SHARE.MAX_DECODED_BYTES);

        const encoded = await encodeShare(payload);
        expect(encoded).toBeDefined();
        expect(await decodeShare(encoded ?? '')).toEqual(payload);
    });
});
