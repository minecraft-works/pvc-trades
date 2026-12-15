import { beforeEach, describe, expect, test } from 'vitest';

import { RATE_LIMITS, SYNC_LIMITS } from '../../src/contracts/limits.js';
import { createSyncWorkerStub } from '../../tests/helpers/sync-worker-stub.js';
import { CLAIM_FAILURE_BUDGET, CLAIM_WINDOW_MS, PairingStore } from './pairing-store.js';

const ACCOUNT = 'A'.repeat(22);

describe('PairingStore', () => {
    let store: PairingStore;
    let clock: { now: number };

    function guessWrong(times: number): void {
        for (let index = 0; index < times; index++) {
            expect(store.claim(`wrong-${String(index)}`)).toEqual({ status: 'unknown' });
        }
    }

    beforeEach(() => {
        // The start of a window, so a test's claims stay in one
        clock = { now: CLAIM_WINDOW_MS * 1000 };
        store = new PairingStore(createSyncWorkerStub().account('directory').state.storage.sql, () => clock.now);
    });

    test('a code joins its account once, and not after it expired', () => {
        store.add(ACCOUNT, 'h1', clock.now + SYNC_LIMITS.PAIRING_CODE_TTL_MS);
        expect(store.claim('h1')).toEqual({ status: 'claimed', accountId: ACCOUNT });
        expect(store.claim('h1')).toEqual({ status: 'unknown' });

        store.add(ACCOUNT, 'h2', clock.now + 1);
        clock.now += 1;
        expect(store.claim('h2')).toEqual({ status: 'unknown' });
    });

    test('refuses every claim, a right one too, once the window has its budget of wrong ones', () => {
        store.add(ACCOUNT, 'right', clock.now + 2 * CLAIM_WINDOW_MS);
        guessWrong(CLAIM_FAILURE_BUDGET);

        expect(store.claim('right')).toEqual({ status: 'locked' });
        expect(store.claim('wrong')).toEqual({ status: 'locked' });

        // The next window starts a new budget, and the refused code was not used up
        clock.now += CLAIM_WINDOW_MS;
        expect(store.claim('right')).toEqual({ status: 'claimed', accountId: ACCOUNT });
    });

    test('a right claim does not count against the budget', () => {
        guessWrong(CLAIM_FAILURE_BUDGET - 1);
        store.add(ACCOUNT, 'right', clock.now + SYNC_LIMITS.PAIRING_CODE_TTL_MS);
        expect(store.claim('right')).toEqual({ status: 'claimed', accountId: ACCOUNT });

        guessWrong(1);
        expect(store.claim('another')).toEqual({ status: 'locked' });
    });

    test('one network fewer than 20 at its own limit can\'t lock pairing', () => {
        const perNetwork = RATE_LIMITS.ACCOUNTS.limit * CLAIM_WINDOW_MS / (RATE_LIMITS.ACCOUNTS.periodSeconds * 1000);
        guessWrong(19 * perNetwork);
        store.add(ACCOUNT, 'right', clock.now + SYNC_LIMITS.PAIRING_CODE_TTL_MS);

        expect(store.claim('right')).toEqual({ status: 'claimed', accountId: ACCOUNT });
        expect(CLAIM_FAILURE_BUDGET).toBeGreaterThanOrEqual(20 * perNetwork);
    });

    test('a new window forgets the wrong claims of the last one', () => {
        guessWrong(CLAIM_FAILURE_BUDGET - 1);
        clock.now += CLAIM_WINDOW_MS;
        guessWrong(CLAIM_FAILURE_BUDGET - 1);
        store.add(ACCOUNT, 'right', clock.now + SYNC_LIMITS.PAIRING_CODE_TTL_MS);
        expect(store.claim('right')).toEqual({ status: 'claimed', accountId: ACCOUNT });
    });
});
