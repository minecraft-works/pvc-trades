import { describe, expect, it, vi } from 'vitest';

import { type BindingProbe, isBindingBlocked } from './oxc-binding-blocked.js';

function dlopenError(message: string): Error {
    return Object.assign(new Error(message), { code: 'ERR_DLOPEN_FAILED' });
}

const BLOCKED = dlopenError('An Application Control policy has blocked this file.\r\n\\\\?\\C:\\repo\\parser.win32-x64-msvc.node');

function probe(overrides: Partial<BindingProbe>): BindingProbe {
    return { ci: false, platform: 'win32', loadError: () => BLOCKED, ...overrides };
}

describe('isBindingBlocked', () => {
    it('recognises Application Control refusing the binding', () => {
        expect(isBindingBlocked(probe({}))).toBe(true);
    });

    it('is not blocked when the binding loads', () => {
        expect(isBindingBlocked(probe({ loadError: vi.fn<() => unknown>() }))).toBe(false);
    });

    it('is not blocked by other load errors', () => {
        expect(isBindingBlocked(probe({ loadError: () => dlopenError('The specified module could not be found.') }))).toBe(false);
        expect(isBindingBlocked(probe({ loadError: () => Object.assign(new Error(BLOCKED.message), { code: 'MODULE_NOT_FOUND' }) }))).toBe(false);
        expect(isBindingBlocked(probe({ loadError: () => BLOCKED.message }))).toBe(false);
    });

    it('never applies in CI or outside Windows', () => {
        const loadError = vi.fn<() => unknown>(() => BLOCKED);
        expect(isBindingBlocked(probe({ ci: true, loadError }))).toBe(false);
        expect(isBindingBlocked(probe({ platform: 'linux', loadError }))).toBe(false);
        expect(loadError).not.toHaveBeenCalled();
    });
});
