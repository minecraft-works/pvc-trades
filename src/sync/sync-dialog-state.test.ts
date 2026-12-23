import { describe, expect, test } from 'vitest';

import { SYNC_LIMITS } from '../contracts/limits.js';
import type { SyncDevice } from '../contracts/sync-devices.js';
import { type DeviceList, PairingCode, type Schedule, showsChange, withoutDevice } from './sync-dialog-state.js';

const TTL = SYNC_LIMITS.PAIRING_CODE_TTL_MS;

const device = (id: string): SyncDevice => ({ id, name: id, kind: 'web', created: 1, seen: 1 });
const listed = (...ids: string[]): DeviceList => ({ status: 'listed', devices: ids.map(device), self: 'laptop' });

/**
 * A clock and timers a test moves on by hand
 * @returns The clock, the schedule, a way to move time on, and the number of timers waiting
 */
function fakeTime(): { now: () => number; schedule: Schedule; advance: (ms: number) => void; pending: () => number } {
    let time = 1_000_000;
    let timers: { at: number; callback: () => void }[] = [];
    return {
        now: () => time,
        schedule: (callback, delayMs) => {
            const timer = { at: time + delayMs, callback };
            timers.push(timer);
            return () => { timers = timers.filter(other => other !== timer); };
        },
        advance: (ms) => {
            time += ms;
            const due = timers.filter(timer => timer.at <= time);
            timers = timers.filter(timer => timer.at > time);
            for (const timer of due) { timer.callback(); }
        },
        pending: () => timers.length,
    };
}

function pairingWithFakeTime(): { pairing: PairingCode; time: ReturnType<typeof fakeTime>; expired: () => number } {
    const time = fakeTime();
    let expired = 0;
    const pairing = new PairingCode({ onExpired: () => { expired += 1; }, now: time.now, schedule: time.schedule });
    return { pairing, time, expired: () => expired };
}

describe('showsChange', () => {
    test('a list showing the joined device, or without the removed one, is current', () => {
        expect(showsChange(listed('laptop', 'game'), { type: 'devices', joined: 'game' })).toBe(true);
        expect(showsChange(listed('laptop'), { type: 'devices', removed: 'game' })).toBe(true);
    });

    test('a list without the joined device, or still with the removed one, is not', () => {
        expect(showsChange(listed('laptop'), { type: 'devices', joined: 'game' })).toBe(false);
        expect(showsChange(listed('laptop', 'game'), { type: 'devices', removed: 'game' })).toBe(false);
    });

    test('a change that doesn\'t say what changed, or a list loading or failed, always asks again', () => {
        expect(showsChange(listed('laptop'), { type: 'devices' })).toBe(false);
        expect(showsChange({ status: 'loading' }, { type: 'devices', removed: 'game' })).toBe(false);
        expect(showsChange({ status: 'failed' }, { type: 'devices', joined: 'game' })).toBe(false);
    });
});

describe('withoutDevice', () => {
    test('drops a removed device from a listed list, and leaves others as they are', () => {
        expect(withoutDevice(listed('laptop', 'game'), 'game')).toEqual(listed('laptop'));
        expect(withoutDevice({ status: 'loading' }, 'game')).toEqual({ status: 'loading' });
    });
});

describe('PairingCode', () => {
    test('starts with no code', () => {
        expect(pairingWithFakeTime().pairing.current()).toEqual({ status: 'none' });
    });

    test('a code shown expires five minutes after it was asked for, on this device\'s clock, and tells once', () => {
        const { pairing, time, expired } = pairingWithFakeTime();
        // Asked for a second ago: the answer took that long
        pairing.show('ABCDEFGH', time.now() - 1000);
        expect(pairing.current()).toEqual({ status: 'shown', code: 'ABCDEFGH', expiresAt: time.now() - 1000 + TTL });

        time.advance(TTL - 1001);
        expect(pairing.current().status).toBe('shown');
        time.advance(1);
        expect(pairing.current()).toEqual({ status: 'expired' });
        expect(expired()).toBe(1);
        expect(time.pending()).toBe(0);
    });

    test('a new code cancels the timer of the one it replaces', () => {
        const { pairing, time, expired } = pairingWithFakeTime();
        pairing.show('AAAAAAAA', time.now());
        time.advance(TTL - 10);
        pairing.show('BBBBBBBB', time.now());

        time.advance(10);
        expect(pairing.current()).toMatchObject({ status: 'shown', code: 'BBBBBBBB' });
        expect(expired()).toBe(0);
        expect(time.pending()).toBe(1);
    });

    test('clearing ends the code and its timer', () => {
        const { pairing, time, expired } = pairingWithFakeTime();
        pairing.show('ABCDEFGH', time.now());

        pairing.clear();
        time.advance(TTL);

        expect(pairing.current()).toEqual({ status: 'none' });
        expect(expired()).toBe(0);
        expect(time.pending()).toBe(0);
    });

    test('a device that joined used the shown code: it ends, with the device, and never expires', () => {
        const { pairing, time, expired } = pairingWithFakeTime();
        pairing.show('ABCDEFGH', time.now());

        expect(pairing.devicesChanged({ type: 'devices', joined: 'game' })).toBe(true);
        time.advance(TTL);

        expect(pairing.current()).toEqual({ status: 'used', deviceId: 'game' });
        expect(expired()).toBe(0);
    });

    test('a removal, or a join without a code shown, leaves the pairing as it is', () => {
        const { pairing, time } = pairingWithFakeTime();
        expect(pairing.devicesChanged({ type: 'devices', joined: 'game' })).toBe(false);
        expect(pairing.current()).toEqual({ status: 'none' });

        pairing.show('ABCDEFGH', time.now());
        expect(pairing.devicesChanged({ type: 'devices', removed: 'phone' })).toBe(false);
        expect(pairing.devicesChanged({ type: 'devices' })).toBe(false);
        expect(pairing.current().status).toBe('shown');

        time.advance(TTL);
        expect(pairing.devicesChanged({ type: 'devices', joined: 'game' })).toBe(false);
        expect(pairing.current()).toEqual({ status: 'expired' });
    });

    test('runs on the page\'s clock without a timer given', async () => {
        let expired = false;
        const pairing = new PairingCode({ onExpired: () => { expired = true; } });

        pairing.show('ABCDEFGH', Date.now() - TTL);
        await new Promise((resolve) => { setTimeout(resolve, 0); });

        expect(expired).toBe(true);
        expect(pairing.current()).toEqual({ status: 'expired' });
    });
});
