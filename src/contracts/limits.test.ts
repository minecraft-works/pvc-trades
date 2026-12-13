import { describe, expect, test } from 'vitest';

import { MAP_ART_PACING, RATE_LIMITS, SYNC_LIMITS } from './limits.js';
import { normalizePairingCode, PAIRING_ALPHABET } from './sync-tokens.js';

describe('the limits fit what they limit', () => {
    test('a client pacing its map art requests stays within the Worker\'s rate limit, and waits out a 429', () => {
        const { limit, periodSeconds } = RATE_LIMITS.MAP_ART;
        expect(Math.ceil(periodSeconds * 1000 / MAP_ART_PACING.REQUEST_GAP_MS)).toBeLessThanOrEqual(limit);
        expect(MAP_ART_PACING.RATE_LIMITED_WAIT_MS).toBeGreaterThanOrEqual(periodSeconds * 1000);
    });

    test('a group move of the most maps, each a hash, fits its body', () => {
        const body = { maps: Array.from({ length: SYNC_LIMITS.MAX_GROUP_MAPS }, () => 'f'.repeat(64)), to: 'g'.repeat(32) };
        expect(new TextEncoder().encode(JSON.stringify(body)).byteLength).toBeLessThanOrEqual(SYNC_LIMITS.MAX_GROUP_BYTES);
    });

    test('a pairing code has the length the codes are read with', () => {
        const code = PAIRING_ALPHABET.slice(0, SYNC_LIMITS.PAIRING_CODE_LENGTH);
        expect(normalizePairingCode(code)).toBe(code);
        expect(normalizePairingCode(`${code}0`)).toBeUndefined();
    });
});
