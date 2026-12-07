import { describe, expect, it, vi } from 'vitest';

import { APPLICATION_CONTROL_BLOCKED, isTsgolintBlocked, type TsgolintProbe } from './tsgolint-blocked.js';

function probe(overrides: Partial<TsgolintProbe>): TsgolintProbe {
    return {
        ci: false,
        platform: 'win32',
        startError: () => 'UNKNOWN',
        shellStatus: () => APPLICATION_CONTROL_BLOCKED,
        ...overrides,
    };
}

describe('isTsgolintBlocked', () => {
    it.each(['UNKNOWN', 'EPERM', 'EACCES'])('falls back when Application Control refuses the start (%s)', (code) => {
        expect(isTsgolintBlocked(probe({ startError: () => code }))).toBe(true);
    });

    it('fails normally when tsgolint starts', () => {
        expect(isTsgolintBlocked(probe({ startError: vi.fn<() => string | undefined>() }))).toBe(false);
    });

    it('fails normally on other start errors', () => {
        expect(isTsgolintBlocked(probe({ startError: () => 'ENOENT' }))).toBe(false);
    });

    it('fails normally when Windows gives another reason', () => {
        expect(isTsgolintBlocked(probe({ shellStatus: () => 1 }))).toBe(false);
    });

    it('never falls back in CI or off Windows, without probing', () => {
        const startError = vi.fn(() => 'UNKNOWN');
        expect(isTsgolintBlocked(probe({ ci: true, startError }))).toBe(false);
        expect(isTsgolintBlocked(probe({ platform: 'linux', startError }))).toBe(false);
        expect(startError).not.toHaveBeenCalled();
    });
});
