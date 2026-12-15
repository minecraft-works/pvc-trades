import { describe, expect, it } from 'vitest';

import { findPlaywrightImageDrift } from './playwright-image.js';

function lockfile(version: string, core = version): unknown {
    return { packages: { '': {}, 'node_modules/@playwright/test': { version }, 'node_modules/playwright-core': { version: core } } };
}

const ci = (tag: string): { path: string; text: string } => ({
    path: '.github/workflows/ci.yml',
    text: `jobs:\n  e2e:\n    container:\n      image: mcr.microsoft.com/playwright:${tag}\n`
});

describe('findPlaywrightImageDrift', () => {
    it('accepts an image of the installed Playwright', () => {
        expect(findPlaywrightImageDrift(lockfile('1.65.2'), [ci('v1.65.2-noble')])).toStrictEqual([]);
    });

    it('reports an image left behind by a Playwright update, with the tag to set', () => {
        expect(findPlaywrightImageDrift(lockfile('1.66.0'), [ci('v1.65.2-noble')])).toStrictEqual([
            '.github/workflows/ci.yml:4 runs mcr.microsoft.com/playwright:v1.65.2-noble, but Playwright is 1.66.0: '
                + 'set it to mcr.microsoft.com/playwright:v1.66.0-noble'
        ]);
    });

    it('checks every image in every workflow', () => {
        const other = { path: '.github/workflows/other.yml', text: 'image: "mcr.microsoft.com/playwright:v1.64.0"' };
        const problems = findPlaywrightImageDrift(lockfile('1.65.2'), [ci('v1.65.2-noble'), other]);
        expect(problems).toHaveLength(1);
        expect(problems[0]).toContain('other.yml:1');
        expect(problems[0]).toMatch(/set it to mcr\.microsoft\.com\/playwright:v1\.65\.2$/u);
    });

    it('reports workflows without the image, so the check never passes by checking nothing', () => {
        expect(findPlaywrightImageDrift(lockfile('1.65.2'), [{ path: 'a.yml', text: 'runs-on: ubuntu-latest' }])[0]).toContain('no mcr.microsoft.com/playwright image');
    });

    it('reports a playwright-core of another release than @playwright/test', () => {
        expect(findPlaywrightImageDrift(lockfile('1.65.2', '1.66.0'), [ci('v1.65.2-noble')])[0]).toContain('differ');
    });

    it('reports a lockfile without Playwright or in another format', () => {
        expect(findPlaywrightImageDrift({ packages: {} }, [ci('v1.65.2-noble')])[0]).toContain('not in package-lock.json');
        expect(findPlaywrightImageDrift([], [ci('v1.65.2-noble')])[0]).toContain('expected format');
    });
});
