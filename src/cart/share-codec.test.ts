import * as fc from 'fast-check';
import { afterEach, describe, expect, test, vi } from 'vitest';

import { decodeShare, encodeShare, type SharePayload } from './share-codec.js';
import { SHARE } from './share-limits.js';

const KEY = '100,64,-200,overworld,Elytra,Diamond|1:12';
// Each property run compresses and inflates through streams; under a parallel coverage run (npm run check)
// the CPU is shared with the linters, so the properties get more time than the 5 s default
const PROPERTY_TIMEOUT_MS = 30_000;
const CART: SharePayload = { i: [[KEY, 2], ['0,64,0,the_nether,Gold ingot,Emerald|8:1', 1]] };

function toBase64Url(bytes: Uint8Array): string {
    return btoa(String.fromCodePoint(...bytes)).replaceAll('+', '-').replaceAll('/', '_').replaceAll('=', '');
}

async function deflate(text: string): Promise<Uint8Array> {
    const stream = new Blob([new TextEncoder().encode(text)]).stream().pipeThrough(new CompressionStream('deflate-raw'));
    return new Uint8Array(await new Response(stream).arrayBuffer());
}

async function compressed(value: unknown): Promise<string> {
    return `1z.${toBase64Url(await deflate(JSON.stringify(value)))}`;
}

function plain(value: unknown): string {
    return `1j.${toBase64Url(new TextEncoder().encode(JSON.stringify(value)))}`;
}

afterEach(() => { vi.unstubAllGlobals(); });

async function expectRefused(text: string): Promise<void> {
    expect(await decodeShare(text)).toBeUndefined();
}

describe('encodeShare and decodeShare', () => {
    test('round-trips with the compressed format', async () => {
        const text = await encodeShare(CART);
        expect(text).toMatch(/^1z\.[\w-]+$/);
        expect(await decodeShare(text ?? '')).toEqual(CART);
    });

    test('compresses repeated keys', async () => {
        const items = Array.from({ length: 20 }, (_, index): [string, number] => [`${index},64,0,overworld,Elytra,Diamond|1:12`, 1]);
        const text = await encodeShare({ i: items });
        expect(text?.length).toBeLessThan(JSON.stringify({ i: items }).length / 2);
    });

    test('round-trips the order and the title', async () => {
        const payload: SharePayload = { ...CART, o: [1, 0], n: 'Beacon run' };
        expect(await decodeShare(await encodeShare(payload) ?? '')).toEqual(payload);
    });

    test('falls back to plain JSON without CompressionStream, and still reads both', async () => {
        const compressedText = await encodeShare(CART);
        vi.stubGlobal('CompressionStream', undefined);
        const text = await encodeShare(CART);
        expect(text).toMatch(/^1j\./);
        expect(await decodeShare(text ?? '')).toEqual(CART);
        expect(await decodeShare(compressedText ?? '')).toEqual(CART);
    });

    test('cannot read the compressed format without DecompressionStream', async () => {
        const text = await encodeShare(CART);
        vi.stubGlobal('DecompressionStream', undefined);
        expect(await decodeShare(text ?? '')).toBeUndefined();
    });

    test('keeps non-ASCII names', async () => {
        const payload: SharePayload = { i: [['1,2,3,overworld,Köttbullar ✨,Émeraude|1:1', 1]], n: 'Fête 🎉' };
        expect(await decodeShare(await encodeShare(payload) ?? '')).toEqual(payload);
    });

    test('refuses to encode a cart outside the limits', async () => {
        const tooMany = Array.from({ length: SHARE.MAX_ITEMS + 1 }, (_, index): [string, number] => [`${index},0,0,overworld,A,B|1:1`, 1]);
        expect(await encodeShare({ i: tooMany })).toBeUndefined();
        expect(await encodeShare({ i: [] })).toBeUndefined();
        expect(await encodeShare({ i: [[KEY, 0]] })).toBeUndefined();
        expect(await encodeShare({ i: [[KEY, 1]], o: [0, 0] })).toBeUndefined();
    });

    test('refuses to encode a link that decoders would refuse as too long', async () => {
        // Random keys do not compress, so 60 of them exceed the limit
        const keys = fc.sample(fc.string({ minLength: SHARE.MAX_KEY_CHARS, maxLength: SHARE.MAX_KEY_CHARS }), { seed: 1, numRuns: SHARE.MAX_ITEMS });
        const items = keys.map((key): [string, number] => [key, 1]);
        expect(await encodeShare({ i: items })).toBeUndefined();
    });
});

describe('decodeShare rejects', () => {
    test.each([
        ['an empty string', ''],
        ['no version', 'abc'],
        ['an unknown version', `2z.${toBase64Url(new Uint8Array([1, 2, 3]))}`],
        ['a version without a payload', '1z.'],
        ['characters outside base64url', '1j.@@@@'],
        ['standard base64 (with +, / and =)', '1j.ab+/=='],
        ['a payload of impossible length', '1j.abcde'],
        ['bytes that are not deflate', `1z.${toBase64Url(new Uint8Array([255, 255, 255, 255]))}`],
        ['JSON that is not JSON', `1j.${toBase64Url(new TextEncoder().encode('{nope'))}`],
        ['invalid UTF-8', `1j.${toBase64Url(new Uint8Array([0xFF, 0xFE, 0xFD]))}`],
    ])('%s', async (_name, text) => {
        expect(await decodeShare(text)).toBeUndefined();
    });

    test.each([
        ['not an object', [1, 2]],
        ['no items', { i: [] }],
        ['too many items', { i: Array.from({ length: SHARE.MAX_ITEMS + 1 }, () => [KEY, 1]) }],
        ['an item that is not a pair', { i: [[KEY]] }],
        ['a key that is not text', { i: [[5, 1]] }],
        ['a key that is too long', { i: [['k'.repeat(SHARE.MAX_KEY_CHARS + 1), 1]] }],
        ['a quantity of zero', { i: [[KEY, 0]] }],
        ['a quantity over the limit', { i: [[KEY, SHARE.MAX_QUANTITY + 1]] }],
        ['a fractional quantity', { i: [[KEY, 1.5]] }],
        ['an order of the wrong length', { i: [[KEY, 1], [KEY, 2]], o: [0] }],
        ['an order that repeats an index', { i: [[KEY, 1], [KEY, 2]], o: [0, 0] }],
        ['an order with an index out of range', { i: [[KEY, 1], [KEY, 2]], o: [0, 2] }],
        ['a title that is too long', { i: [[KEY, 1]], n: 'x'.repeat(SHARE.MAX_TITLE_CHARS + 1) }],
    ])('a payload with %s', async (_name, value) => {
        expect(await decodeShare(plain(value))).toBeUndefined();
        expect(await decodeShare(await compressed(value))).toBeUndefined();
    });

    test('a link longer than the limit', async () => {
        const text = `1j.${'A'.repeat(SHARE.MAX_ENCODED_CHARS)}`;
        expect(await decodeShare(text)).toBeUndefined();
    });

    test('a link that inflates beyond the limit (zip bomb), without inflating it all', async () => {
        const huge = `{"i":[["${'a'.repeat(SHARE.MAX_DECODED_BYTES * 20)}",1]]}`;
        const bomb = `1z.${toBase64Url(await deflate(huge))}`;
        expect(bomb.length).toBeLessThan(SHARE.MAX_ENCODED_CHARS);
        expect(await decodeShare(bomb)).toBeUndefined();
    });

    test('a link right below the inflate limit is read', async () => {
        const padding = ' '.repeat(SHARE.MAX_DECODED_BYTES - JSON.stringify(CART).length);
        const text = `1z.${toBase64Url(await deflate(JSON.stringify(CART) + padding))}`;
        expect(await decodeShare(text)).toEqual(CART);
    });

    test('ignores unknown fields a later version may add', async () => {
        expect(await decodeShare(plain({ ...CART, x: 'later' }))).toEqual(CART);
    });
});

describe('properties', { timeout: PROPERTY_TIMEOUT_MS }, () => {
    const key = fc.string({ maxLength: SHARE.MAX_KEY_CHARS });
    const item = fc.tuple(key, fc.integer({ min: 1, max: SHARE.MAX_QUANTITY }));
    const payload = fc.record({
        i: fc.array(item, { minLength: 1, maxLength: 12 }),
        n: fc.option(fc.string({ maxLength: SHARE.MAX_TITLE_CHARS }), { nil: undefined }),
    }, { requiredKeys: ['i'] }).chain(base => fc.option(fc.shuffledSubarray(base.i.map((_, index) => index), { minLength: base.i.length }), { nil: undefined })
        .map((order): SharePayload => (order ? { ...base, o: order } : base)));

    test('decode(encode(x)) is x', async () => {
        await fc.assert(fc.asyncProperty(payload, async value => {
            const text = await encodeShare(value);
            expect(text).toBeDefined();
            expect(await decodeShare(text ?? '')).toEqual(structuredClone(value));
        }), { numRuns: 100 });
    });

    test('decoding garbage never throws', async () => {
        await expect(fc.assert(fc.asyncProperty(fc.string({ maxLength: 300 }), expectRefused), { numRuns: 300 })).resolves.toBeUndefined();
    });

    test('decoding garbage behind a valid version never throws', async () => {
        const property = fc.asyncProperty(fc.constantFrom('1z.', '1j.'), fc.string({ unit: 'binary', maxLength: 200 }), async (version, rest) => {
            await expectRefused(version + rest);
            await expectRefused(version + toBase64Url(Uint8Array.from(rest, character => character.codePointAt(0) ?? 0)));
        });
        await expect(fc.assert(property, { numRuns: 300 })).resolves.toBeUndefined();
    });
});
