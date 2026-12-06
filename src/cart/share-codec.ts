/**
 * Shareable cart links (ADR-031): the pure codec between a cart and the text
 * after `#cart=` in a URL. The text is `<version>.<payload>`:
 *
 * - `1z.` base64url(deflate-raw(JSON)), made with `CompressionStream`
 * - `1j.` base64url(JSON), for browsers without `CompressionStream`
 *
 * A decoder accepts both. The JSON is `{ i: [[tradeKey, quantity], …],
 * o?: stop order (indexes into i), n?: title }`. A link is external data: its
 * size, its inflated size and its shape are all checked, and decoding never
 * throws.
 *
 * @module cart/share-codec
 */

import * as v from 'valibot';

import { SHARE } from './share-limits.js';

const ShareItemSchema = v.strictTuple([
    v.string(),
    v.pipe(v.number(), v.safeInteger(), v.minValue(1), v.maxValue(SHARE.MAX_QUANTITY)),
]);

// Length limits are checked in `validate`, next to the stop order check
const SharePayloadSchema = v.object({
    i: v.pipe(v.array(ShareItemSchema), v.minLength(1)),
    o: v.optional(v.array(v.pipe(v.number(), v.safeInteger(), v.minValue(0)))),
    n: v.optional(v.string()),
});

/** What a link carries (the JSON of format version 1) */
export type SharePayload = v.InferOutput<typeof SharePayloadSchema>;

const COMPRESSED_VERSION = '1z.';
const PLAIN_VERSION = '1j.';
const BASE64URL = /^[\w-]*$/;
const BYTE_CHUNK = 0x80_00;

/**
 * Whether a stop order is a permutation of the item indexes
 * @param order - The `o` field
 * @param itemCount - Number of items
 * @returns True when every index 0..itemCount-1 appears exactly once
 */
function isPermutation(order: readonly number[], itemCount: number): boolean {
    return order.length === itemCount && new Set(order).size === itemCount && order.every(index => index < itemCount);
}

/**
 * Check a payload against the format's limits
 * @param value - Candidate payload, from a link or from the cart
 * @returns The payload, or undefined when it breaks a limit
 */
function validate(value: unknown): SharePayload | undefined {
    const parsed = v.safeParse(SharePayloadSchema, value);
    if (!parsed.success) { return undefined; }
    const { i: items, o: order, n: title = '' } = parsed.output;
    const withinLimits = items.length <= SHARE.MAX_ITEMS
        && items.every(([key]) => key.length <= SHARE.MAX_KEY_CHARS)
        && title.length <= SHARE.MAX_TITLE_CHARS;
    return withinLimits && (order === undefined || isPermutation(order, items.length)) ? parsed.output : undefined;
}

/**
 * Bytes to unpadded base64url
 * @param bytes - Bytes to encode
 * @returns Text of `A-Z a-z 0-9 - _`
 */
function toBase64Url(bytes: Uint8Array): string {
    let binary = '';
    for (let start = 0; start < bytes.length; start += BYTE_CHUNK) {
        binary += String.fromCodePoint(...bytes.subarray(start, start + BYTE_CHUNK));
    }
    return btoa(binary).replaceAll('+', '-').replaceAll('/', '_').replaceAll('=', '');
}

/**
 * Unpadded base64url to bytes
 * @param text - Encoded text
 * @returns The bytes, or undefined when the text is not base64url
 */
function fromBase64Url(text: string): Uint8Array<ArrayBuffer> | undefined {
    if (!BASE64URL.test(text) || text.length % 4 === 1) { return undefined; }
    const binary = atob(text.replaceAll('-', '+').replaceAll('_', '/'));
    return Uint8Array.from(binary, character => character.codePointAt(0) ?? 0);
}

/** A compressor or decompressor, as `pipeThrough` takes it */
interface Transform {
    readonly readable: ReadableStream<Uint8Array>;
    readonly writable: WritableStream<Uint8Array<ArrayBuffer>>;
}

/**
 * Run bytes through a compression stream
 * @param bytes - Input
 * @param stream - Compressor or decompressor
 * @param maxBytes - Output limit: reading stops, and the result is undefined, beyond it
 * @returns The output bytes
 */
async function pump(bytes: Uint8Array<ArrayBuffer>, stream: Transform, maxBytes: number): Promise<Uint8Array | undefined> {
    const reader = new Blob([bytes]).stream().pipeThrough(stream).getReader();
    const chunks: Uint8Array[] = [];
    let total = 0;
    for (;;) {
        const { done, value } = await reader.read();
        if (done) { break; }
        total += value.length;
        if (total > maxBytes) {
            await reader.cancel();
            return undefined;
        }
        chunks.push(value);
    }
    const output = new Uint8Array(total);
    let offset = 0;
    for (const chunk of chunks) {
        output.set(chunk, offset);
        offset += chunk.length;
    }
    return output;
}

/**
 * Turn a cart into the text after `#cart=`
 * @param payload - Cart to share
 * @returns The text, or undefined when the cart is outside the format's limits
 *   (more than `SHARE.MAX_ITEMS` trades, or the text would exceed `SHARE.MAX_ENCODED_CHARS`)
 */
export async function encodeShare(payload: SharePayload): Promise<string | undefined> {
    const valid = validate(payload);
    if (!valid) { return undefined; }
    const json = new TextEncoder().encode(JSON.stringify(valid));
    let encoded: string;
    if (typeof CompressionStream === 'function') {
        const packed = await pump(json, new CompressionStream('deflate-raw'), SHARE.MAX_DECODED_BYTES);
        if (!packed) { return undefined; }
        encoded = COMPRESSED_VERSION + toBase64Url(packed);
    } else {
        encoded = PLAIN_VERSION + toBase64Url(json);
    }
    return encoded.length <= SHARE.MAX_ENCODED_CHARS ? encoded : undefined;
}

/**
 * Read the text after `#cart=`. Never throws.
 * @param text - `<version>.<payload>` from a link
 * @returns The cart, or undefined when the text is too long, of an unknown version,
 *   corrupt, inflates beyond `SHARE.MAX_DECODED_BYTES` or breaks the format's limits
 */
export async function decodeShare(text: string): Promise<SharePayload | undefined> {
    try {
        if (text.length > SHARE.MAX_ENCODED_CHARS) { return undefined; }
        const version = text.slice(0, COMPRESSED_VERSION.length);
        const bytes = fromBase64Url(text.slice(version.length));
        if (!bytes) { return undefined; }
        let json: Uint8Array | undefined;
        if (version === COMPRESSED_VERSION) {
            json = typeof DecompressionStream === 'function'
                ? await pump(bytes, new DecompressionStream('deflate-raw'), SHARE.MAX_DECODED_BYTES)
                : undefined;
        } else if (version === PLAIN_VERSION) {
            json = bytes;
        }
        if (!json) { return undefined; }
        const value: unknown = JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(json));
        return validate(value);
    } catch {
        return undefined;
    }
}
