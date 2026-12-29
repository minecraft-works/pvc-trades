import { readFileSync } from 'node:fs';

import { describe, expect, test } from 'vitest';

import { SYNC_LIMITS } from '../contracts/limits.js';
import { readServerMessage, type ServerMessage } from '../contracts/sync-messages.js';
import { parseSnapshot, SyncEngine } from './sync-engine.js';

const welcome = (entries: Extract<ServerMessage, { type: 'welcome' }>['entries'], options: { full?: boolean; applied?: number[]; rev?: number } = {}): ServerMessage => ({
    entries, type: 'welcome', deviceId: 'me', rev: options.rev ?? 1, full: options.full ?? true, applied: options.applied ?? [], watchers: 0,
});

/**
 * An engine that joined an account holding these watchlist entries, its store showing them
 * @param keys - Watched items
 * @returns Engine
 */
function joined(...keys: string[]): SyncEngine {
    const engine = SyncEngine.start('join');
    engine.receive(welcome(keys.map(k => ({ k, c: 'watchlist', v: { addedAt: 1 } }))));
    engine.reconcile('watchlist', engine.desired('watchlist'));
    return engine;
}

describe('local changes', () => {
    test('a joining device sends nothing before its store matched the account', () => {
        const engine = SyncEngine.start('join');

        expect(engine.localChanged('watchlist', new Map([['beacon', { addedAt: 1 }]]))).toEqual([]);
        expect(engine.isReconciled('watchlist')).toBe(false);
        expect(engine.pending()).toEqual([]);
    });

    test('a device that creates the account sends every entry it has', () => {
        const engine = SyncEngine.start('create');

        expect(engine.localChanged('watchlist', new Map([['beacon', { addedAt: 1 }]]))).toEqual([{ c: 'watchlist', k: 'beacon', v: { addedAt: 1 } }]);
        expect(engine.pending()).toHaveLength(1);
    });

    test('only what differs from the baseline is sent, a removed entry as a deletion', () => {
        const engine = joined('beacon', 'elytra');

        const ops = engine.localChanged('watchlist', new Map<string, unknown>([['beacon', { addedAt: 1 }], ['totem', { addedAt: 2 }]]));

        expect(ops).toEqual([{ c: 'watchlist', k: 'totem', v: { addedAt: 2 } }, { c: 'watchlist', k: 'elytra' }]);
        expect([...engine.desired('watchlist').keys()]).toEqual(['beacon', 'totem']);
    });

    test('operations are split into messages of at most 100', () => {
        const engine = SyncEngine.start('create');

        engine.queue(Array.from({ length: SYNC_LIMITS.MAX_OPS_PER_MESSAGE + 1 }, (_unused, index) => ({ c: 'progress' as const, k: String(index), v: true })));

        expect(engine.pending().map(message => message.ops.length)).toEqual([SYNC_LIMITS.MAX_OPS_PER_MESSAGE, 1]);
    });
});

describe('server messages', () => {
    test('a full welcome replaces what was known and reports the collections that changed', () => {
        const engine = joined('beacon');

        const changed = engine.receive(welcome([{ c: 'progress', k: 'a', v: true }], { rev: 5 }));

        expect(changed).toEqual(new Set(['watchlist', 'progress']));
        expect(engine.desired('watchlist').size).toBe(0);
        expect(engine.revision).toBe(5);
    });

    test('a welcome drops the pending messages it says were applied', () => {
        const engine = joined();
        engine.queue([{ c: 'progress', k: 'a', v: true }]);
        const [message] = engine.pending();

        engine.receive(welcome([], { full: false, applied: [message?.id ?? -1] }));

        expect(engine.pending()).toEqual([]);
    });

    test('an ack makes the pending change known; an error with its id drops it', () => {
        const engine = joined();
        engine.queue([{ c: 'progress', k: 'a', v: true }]);
        engine.queue([{ c: 'progress', k: 'b', v: true }]);
        const [first, second] = engine.pending();

        engine.receive({ type: 'ack', id: first?.id ?? -1, rev: 2 });
        engine.receive({ type: 'error', code: 'limit', id: second?.id ?? -1 });

        expect(engine.pending()).toEqual([]);
        expect([...engine.desired('progress').keys()]).toEqual(['a']);
        expect(engine.revision).toBe(2);
    });

    test('changes with an entry of a collection a newer server added keep the rest, and the state stays loadable', () => {
        const engine = joined();
        const text = readFileSync(new URL('../../docs/sync-protocol/examples/server-changes-unknown-collection.json', import.meta.url), 'utf8');
        const message = readServerMessage(text);
        if (!message) { throw new Error('example not read'); }

        expect(engine.receive(message)).toEqual(new Set(['progress']));
        expect(engine.revision).toBe(45);
        const restored = parseSnapshot(structuredClone(engine.snapshot()));
        expect(restored).toBeDefined();
        expect(restored?.known).not.toHaveProperty('notes');
    });
});

describe('saved state', () => {
    test('a snapshot restores the same engine', () => {
        const engine = joined('beacon');
        engine.queue([{ c: 'progress', k: 'a', v: true }]);

        const restored = new SyncEngine(parseSnapshot(structuredClone(engine.snapshot())) ?? { known: {}, baseline: {}, pending: [] });

        expect(restored.snapshot()).toEqual(engine.snapshot());
        expect(restored.isReconciled('watchlist')).toBe(true);
    });

    test('a saved state that isn\'t one is refused', () => {
        expect(parseSnapshot({ known: {}, baseline: {} })).toBeUndefined();
        expect(parseSnapshot({ known: { notes: {} }, baseline: {}, pending: [] })).toBeUndefined();
    });

    test('a snapshot from before a new collection existed requests a full snapshot once, then resumes incremental since', () => {
        const legacy = new SyncEngine({ rev: 49, known: {}, baseline: { watchlist: {} }, pending: [] });
        expect(legacy.revision).toBe(49);
        expect(legacy.sinceRevision).toBeUndefined();

        legacy.receive(welcome([{ c: 'bookmarks', k: 'bm_1', v: { x: 1, y: 64, z: 2, world: 'overworld', color: '#38f2a8', addedAt: 1 } }]));
        expect(legacy.sinceRevision).toBe(1);
        expect(legacy.desired('bookmarks').has('bm_1')).toBe(true);
    });
});
