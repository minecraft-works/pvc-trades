/**
 * Random ids, secrets and pairing codes, and the hash under which secrets
 * and codes are stored (Web Crypto, in Workers and in Node).
 *
 * @module workers/sync/crypto
 */

import { SYNC_LIMITS } from '../../src/contracts/limits.js';
import { PAIRING_ALPHABET } from '../../src/contracts/sync-tokens.js';

/** Bytes of an account id (128 bits, 22 characters) */
export const ACCOUNT_ID_BYTES = 16;
/** Bytes of a device secret (256 bits, 43 characters) */
export const SECRET_BYTES = 32;
/** Bytes of a device id (96 bits, 16 characters) */
export const DEVICE_ID_BYTES = 12;

/**
 * Random bytes as unpadded base64url
 * @param byteCount - How many random bytes
 * @returns Text of `A-Z a-z 0-9 - _`
 */
export function randomBase64Url(byteCount: number): string {
    const bytes = crypto.getRandomValues(new Uint8Array(byteCount));
    return btoa(String.fromCodePoint(...bytes)).replaceAll('+', '-').replaceAll('/', '_').replaceAll('=', '');
}

/** A random byte's top 5 bits pick one of the alphabet's 32 characters, each equally likely */
const BITS_DROPPED = 3;

/**
 * A random pairing code
 * @returns 8 characters of {@link PAIRING_ALPHABET} (40 bits)
 */
export function randomPairingCode(): string {
    const bytes = crypto.getRandomValues(new Uint8Array(SYNC_LIMITS.PAIRING_CODE_LENGTH));
    return [...bytes].map(byte => PAIRING_ALPHABET.charAt(byte >>> BITS_DROPPED)).join('');
}

/**
 * SHA-256 of a text, as stored for secrets and codes (a leaked database holds no usable token)
 * @param text - Secret or code
 * @returns Lowercase hex
 */
export async function sha256Hex(text: string): Promise<string> {
    const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text));
    return [...new Uint8Array(digest)].map(byte => byte.toString(16).padStart(2, '0')).join('');
}
