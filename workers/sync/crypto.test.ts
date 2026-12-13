import { describe, expect, test } from 'vitest';

import { normalizePairingCode, PAIRING_ALPHABET } from '../../src/contracts/sync-tokens.js';
import { randomPairingCode } from './crypto.js';

describe('pairing codes', () => {
    test('are valid codes that use every character of the alphabet', () => {
        const codes = Array.from({ length: 1000 }, () => randomPairingCode());
        for (const code of codes) { expect(normalizePairingCode(code)).toBe(code); }
        expect(new Set(codes.join(''))).toEqual(new Set(PAIRING_ALPHABET));
    });
});
