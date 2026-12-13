import { beforeEach, describe, expect, test } from 'vitest';

import { createSyncWorkerStub, type SyncWorkerStub } from '../../../tests/helpers/sync-worker-stub.js';

let stub: SyncWorkerStub;

beforeEach(() => {
    stub = createSyncWorkerStub();
});

describe('the WebSocket route', () => {
    test('takes only an upgrade, for an account id that is one', async () => {
        const response = await stub.fetch('/ws?a=AAAAAAAAAAAAAAAAAAAAAA');
        expect(response.status).toBe(426);
        expect(await response.json()).toEqual({ error: 'websocket-only' });

        const short = await stub.fetch('/ws?a=short', { headers: { Upgrade: 'websocket' } });
        expect(short.status).toBe(400);
        const none = await stub.fetch('/ws', { headers: { Upgrade: 'WebSocket' } });
        expect(none.status).toBe(400);
    });

    test('an upgrade goes to the account\'s object (WebSocketPair only exists in Workers)', async () => {
        const response = await stub.fetch('/ws?a=AAAAAAAAAAAAAAAAAAAAAA', { headers: { Upgrade: 'websocket' } });

        expect(response.status).toBe(500);
        expect(await response.json()).toEqual({ error: 'no-websockets' });
    });
});
