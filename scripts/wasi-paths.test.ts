import { describe, expect, it } from 'vitest';

import { toGuestOptions, toGuestPath, toHostPath } from './wasi-paths.js';

const ROOT = 'C:\\';

describe('toGuestPath', () => {
    it('maps the drive to the WASI root, with either separator and either case', () => {
        expect(toGuestPath(String.raw`C:\Users\me\repo\src`, ROOT)).toBe('/Users/me/repo/src');
        expect(toGuestPath('c:/Users/me/repo/src/main.ts', ROOT)).toBe('/Users/me/repo/src/main.ts');
    });

    it('leaves relative paths, package names and other drives alone', () => {
        expect(toGuestPath('./http.js', ROOT)).toBe('./http.js');
        expect(toGuestPath('valibot', ROOT)).toBe('valibot');
        expect(toGuestPath(String.raw`D:\other\file.ts`, ROOT)).toBe(String.raw`D:\other\file.ts`);
        expect(toGuestPath('C:relative', ROOT)).toBe('C:relative');
    });
});

describe('toHostPath', () => {
    it('puts the drive back in front of a guest path', () => {
        expect(toHostPath('/Users/me/repo/src/main.ts', ROOT)).toBe('C:/Users/me/repo/src/main.ts');
    });

    it('leaves what is not a guest path alone', () => {
        expect(toHostPath(undefined, ROOT)).toBeUndefined();
        expect(toHostPath('Cannot find module', ROOT)).toBe('Cannot find module');
    });
});

describe('toGuestOptions', () => {
    it('translates the paths anywhere in the options, and only those', () => {
        expect(toGuestOptions({
            tsconfig: { configFile: String.raw`C:\repo\tsconfig.json`, references: 'auto' },
            extensions: ['.ts'],
            roots: ['C:/repo'],
            nodePath: false,
            symlinks: undefined
        }, ROOT)).toStrictEqual({
            tsconfig: { configFile: '/repo/tsconfig.json', references: 'auto' },
            extensions: ['.ts'],
            roots: ['/repo'],
            nodePath: false,
            symlinks: undefined
        });
    });
});
