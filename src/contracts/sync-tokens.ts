/**
 * Device sync's tokens and pairing codes (ADR-045, docs/sync-protocol.md
 * "Pairing the mod"): their shapes, and reading a code as a player types it.
 * A contract (ADR-051), shared by the web client and the sync Worker.
 *
 * @module contracts/sync-tokens
 */

/** An account id: 128 random bits, base64url */
const ACCOUNT_ID: Readonly<RegExp> = /^[\w-]{22}$/u;

/** A device token: `<account id>.<secret>`, the secret 256 random bits, base64url */
const TOKEN: Readonly<RegExp> = /^(?<account>[\w-]{22})\.(?<secret>[\w-]{43})$/u;

/** Characters of a pairing code (Crockford base32: no I, L, O or U) */
export const PAIRING_ALPHABET = '0123456789ABCDEFGHJKMNPQRSTVWXYZ';

/**
 * Whether a text is an account id
 * @param text - Text
 * @returns True for 22 base64url characters
 */
export function isAccountId(text: string): boolean {
    return ACCOUNT_ID.test(text);
}

/**
 * Split a device token
 * @param token - `<account id>.<secret>`
 * @returns Account id and secret, or undefined for a malformed token
 */
export function splitToken(token: string): { readonly accountId: string; readonly secret: string } | undefined {
    const groups = TOKEN.exec(token)?.groups;
    const accountId = groups?.['account'];
    const secret = groups?.['secret'];
    return accountId !== undefined && secret !== undefined ? { accountId, secret } : undefined;
}

/** A normalised pairing code: 8 characters of {@link PAIRING_ALPHABET} */
const PAIRING_CODE: Readonly<RegExp> = /^[0-9A-HJKMNP-TV-Z]{8}$/u;

/**
 * Read a pairing code as typed: case, spaces and dashes don't matter, and O, I and L read as 0, 1 and 1
 * @param input - Code as typed or from a link
 * @returns The code's 8 characters, or undefined when it can't be one
 */
export function normalizePairingCode(input: string): string | undefined {
    const code = input.toUpperCase().replaceAll(/[\s-]/gu, '').replaceAll('O', '0').replaceAll(/[IL]/gu, '1');
    return PAIRING_CODE.test(code) ? code : undefined;
}

/**
 * Show a pairing code in two groups of four
 * @param code - Normalised code
 * @returns e.g. `ABCD-EFGH`
 */
export function formatPairingCode(code: string): string {
    return `${code.slice(0, 4)}-${code.slice(4)}`;
}
