import { describe, expect, test } from 'vitest';

import { formatPairingCode, isAccountId, normalizePairingCode, PAIRING_ALPHABET, splitToken } from './sync-tokens.js';

const ACCOUNT = 'q0Zp8ZzW3x7yJmQ3kH1aBw';
const SECRET = 'V'.repeat(43);

describe('tokens', () => {
    test('splits a token into account id and secret', () => {
        expect(splitToken(`${'a'.repeat(22)}.${'b'.repeat(43)}`)).toEqual({ accountId: 'a'.repeat(22), secret: 'b'.repeat(43) });
        expect(splitToken(`${ACCOUNT}.${SECRET}`)).toEqual({ accountId: ACCOUNT, secret: SECRET });
    });

    test.each([
        ['too short', 'a.b'],
        ['no dot', `${ACCOUNT}${SECRET}`],
        ['a short secret', `${ACCOUNT}.${SECRET.slice(1)}`],
        ['a long account id', `${ACCOUNT}x.${SECRET}`],
        ['not base64url', `${ACCOUNT}.${SECRET.slice(1)}+`],
        ['surrounded by spaces', ` ${ACCOUNT}.${SECRET}`],
    ])('a malformed token (%s) splits into nothing', (_name, token) => {
        expect(splitToken(token)).toBeUndefined();
    });

    test('an account id is 22 base64url characters', () => {
        expect(isAccountId(ACCOUNT)).toBe(true);
        expect(isAccountId(`${'a-_'.repeat(7)}z`)).toBe(true);
        for (const text of [ACCOUNT.slice(1), `${ACCOUNT}a`, `${ACCOUNT.slice(1)}/`, '']) {
            expect(isAccountId(text)).toBe(false);
        }
    });
});

describe('pairing codes', () => {
    test('reads pairing codes as people type them', () => {
        expect(normalizePairingCode('abcd-efgh')).toBe('ABCDEFGH');
        expect(normalizePairingCode(' 0OIL 1234 ')).toBe('00111234');
        expect(normalizePairingCode('ABCDEFG')).toBeUndefined();
        expect(normalizePairingCode('ABCDEFGU')).toBeUndefined();
        expect(formatPairingCode('ABCDEFGH')).toBe('ABCD-EFGH');
    });

    test('the alphabet is Crockford base32: 32 characters, no I, L, O or U, each read back as itself', () => {
        expect(new Set(PAIRING_ALPHABET).size).toBe(32);
        expect(PAIRING_ALPHABET).not.toMatch(/[ILOU]/u);
        for (const char of PAIRING_ALPHABET) {
            expect(normalizePairingCode(char.repeat(8))).toBe(char.repeat(8));
        }
    });

    test('a formatted code reads back as the code', () => {
        expect(normalizePairingCode(formatPairingCode('7K3MQ9ZT'))).toBe('7K3MQ9ZT');
    });
});
