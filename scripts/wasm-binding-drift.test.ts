import { describe, expect, it } from 'vitest';

import { findWasmBindingDrift, WASM_BINDING } from './wasm-binding-drift.js';

function lockfile(versions: Record<string, string>): unknown {
    return { packages: { '': {}, ...Object.fromEntries(Object.entries(versions).map(([key, version]) => [key, { version }])) } };
}

const pinned = (version: string): unknown => ({ devDependencies: { [WASM_BINDING]: version } });
const PARSER = 'node_modules/oxc-parser';
const BINDING = `node_modules/${WASM_BINDING}`;

describe('findWasmBindingDrift', () => {
    it('accepts the binding pinned to the installed oxc-parser', () => {
        expect(findWasmBindingDrift(pinned('0.161.0'), lockfile({ [PARSER]: '0.161.0', [BINDING]: '0.161.0' }))).toStrictEqual([]);
    });

    it('reports a binding left behind by an oxc-parser upgrade, with the fix', () => {
        const problems = findWasmBindingDrift(pinned('0.161.0'), lockfile({ 'node_modules/knip/node_modules/oxc-parser': '0.162.0', [BINDING]: '0.161.0' }));
        expect(problems).toHaveLength(2);
        expect(problems[0]).toContain(`npm install -D -E ${WASM_BINDING}@0.162.0`);
    });

    it('reports a range instead of an exact pin', () => {
        expect(findWasmBindingDrift(pinned('^0.161.0'), lockfile({ [PARSER]: '0.161.0', [BINDING]: '0.161.0' }))).toHaveLength(1);
    });

    it('reports a missing binding', () => {
        expect(findWasmBindingDrift({}, lockfile({ [PARSER]: '0.161.0' }))).toHaveLength(2);
    });

    it('reports a binding nothing needs any more', () => {
        expect(findWasmBindingDrift(pinned('0.161.0'), lockfile({ [BINDING]: '0.161.0' }))).toStrictEqual([
            `oxc-parser is no longer installed: remove ${WASM_BINDING} from devDependencies`,
        ]);
    });

    it('reports several oxc-parser versions', () => {
        const lock = lockfile({ [PARSER]: '0.161.0', 'node_modules/other/node_modules/oxc-parser': '0.150.0', [BINDING]: '0.161.0' });
        expect(findWasmBindingDrift(pinned('0.161.0'), lock)[0]).toContain('several oxc-parser versions');
    });

    it('reports files it cannot read', () => {
        expect(findWasmBindingDrift(pinned('0.161.0'), { lockfileVersion: 3 })).toHaveLength(1);
    });
});
