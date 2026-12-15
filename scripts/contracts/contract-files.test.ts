import { readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';

import { describe, expect, test } from 'vitest';

import { RATE_LIMITS } from '../../src/contracts/limits.js';
import { CONSTANTS_PATH, CONTRACT_CONSTANTS } from './contract-constants.js';
import { contractFiles, CONTRACTS_DIR } from './contract-files.js';

const ROOT = path.resolve(import.meta.dirname, '../..');

/**
 * A committed file as git stores it (a Windows checkout has CRLF line endings)
 * @param file - From the repository root
 * @returns Its text
 */
function readCommitted(file: string): string {
    return readFileSync(path.resolve(ROOT, file), 'utf8').replaceAll('\r\n', '\n');
}

const generated = contractFiles(readCommitted);

describe('docs/contracts', () => {
    test.each([...generated.keys()])('%s is up to date (npm run contracts:generate)', (file) => {
        expect(readCommitted(file)).toBe(generated.get(file));
    });

    test('holds only generated files', () => {
        const committed = readdirSync(path.resolve(ROOT, CONTRACTS_DIR)).map(name => `${CONTRACTS_DIR}/${name}`);
        expect(new Set(committed)).toEqual(new Set(generated.keys()));
    });

    test('constants.json holds the constants of the code', () => {
        const { $comment, ...constants } = JSON.parse(readCommitted(CONSTANTS_PATH)) as Record<string, unknown>;

        expect($comment).toContain('Generated');
        expect(constants).toEqual(CONTRACT_CONSTANTS);
    });
});

/**
 * The `[[ratelimits]]` of a wrangler.toml: each table's name and its `simple` limit
 * @param toml - The file
 * @returns Limit and period by binding name
 */
function rateLimitsOf(toml: string): ReadonlyMap<string, { limit: number; period: number }> {
    const limits = new Map<string, { limit: number; period: number }>();
    for (const table of toml.split(/^\[\[ratelimits\]\]$/mu).slice(1)) {
        const body = table.split(/^\[/mu, 1)[0] ?? '';
        const name = /^name\s*=\s*"(?<name>[^"]+)"/mu.exec(body)?.groups?.['name'];
        const simple = /^simple\s*=\s*\{\s*limit\s*=\s*(?<limit>\d+)\s*,\s*period\s*=\s*(?<period>\d+)\s*\}/mu.exec(body)?.groups;
        if (name !== undefined && simple) { limits.set(name, { limit: Number(simple['limit']), period: Number(simple['period']) }); }
    }
    return limits;
}

test('the sync Worker\'s rate limits are those of the contract', () => {
    const toml = readCommitted('workers/sync/wrangler.toml');

    expect(rateLimitsOf(toml)).toEqual(new Map(Object.values(RATE_LIMITS).map(({ binding, limit, periodSeconds }) => [binding, { limit, period: periodSeconds }])));
});
