import * as v from 'valibot';
import { describe, expect, test } from 'vitest';

import { SYNC_LIMITS } from './limits.js';
import { DeviceCredentialsSchema, DeviceListSchema, DeviceRegistrationSchema, PairingCodeSchema } from './sync-devices.js';

describe('DeviceRegistrationSchema', () => {
    test('trims the device\'s name, which must keep 1 to 40 characters', () => {
        expect(v.safeParse(DeviceRegistrationSchema, { name: '  Fabric mod ', kind: 'mod' }).output).toEqual({ name: 'Fabric mod', kind: 'mod' });
        expect(v.safeParse(DeviceRegistrationSchema, { name: `  ${'n'.repeat(SYNC_LIMITS.MAX_DEVICE_NAME_CHARS)}  `, kind: 'web' }).success).toBe(true);
        expect(v.safeParse(DeviceRegistrationSchema, { name: ' '.repeat(3), kind: 'web' }).success).toBe(false);
        expect(v.safeParse(DeviceRegistrationSchema, { name: 'n'.repeat(SYNC_LIMITS.MAX_DEVICE_NAME_CHARS + 1), kind: 'web' }).success).toBe(false);
    });

    test('a device is a browser or the game mod, and a claim carries its code', () => {
        expect(v.safeParse(DeviceRegistrationSchema, { name: 'Phone', kind: 'web', code: 'ABCD-EFGH' }).success).toBe(true);
        expect(v.safeParse(DeviceRegistrationSchema, { name: 'Bot', kind: 'bot' }).success).toBe(false);
        expect(v.safeParse(DeviceRegistrationSchema, { name: 'Phone', kind: 'web', code: 'c'.repeat(21) }).success).toBe(false);
    });
});

describe('answers', () => {
    test('credentials are a token and a device id', () => {
        expect(v.safeParse(DeviceCredentialsSchema, { token: 't', deviceId: 'abc' }).success).toBe(true);
        expect(v.safeParse(DeviceCredentialsSchema, { token: 't', deviceId: 'a b' }).success).toBe(false);
    });

    test('a pairing code expires at a time', () => {
        expect(v.safeParse(PairingCodeSchema, { code: 'ABCDEFGH', expiresAt: 1 }).success).toBe(true);
        expect(v.safeParse(PairingCodeSchema, { code: 'ABCDEFGH', expiresAt: -1 }).success).toBe(false);
    });

    test('the device list names the device that asked', () => {
        const device = { id: 'abc', name: 'Phone', kind: 'web', created: 1, seen: 2 };
        expect(v.safeParse(DeviceListSchema, { devices: [device], self: 'abc' }).success).toBe(true);
        expect(v.safeParse(DeviceListSchema, { devices: [device] }).success).toBe(false);
        expect(v.safeParse(DeviceListSchema, { devices: [{ ...device, kind: 'tv' }], self: 'abc' }).success).toBe(false);
    });
});
