/**
 * Device sync's account, pairing and device requests over HTTP (ADR-045,
 * docs/sync-protocol.md "HTTP"). A contract (ADR-051), shared by the web
 * client and the sync Worker.
 *
 * @module contracts/sync-devices
 */

import * as v from 'valibot';

import { SYNC_LIMITS } from './limits.js';
import { Count } from './primitives.js';
import { DeviceId } from './sync-messages.js';

/** Kinds of device: a browser, or the game mod */
const DEVICE_KINDS = ['web', 'mod'] as const;

/** Body of `POST /accounts` and `POST /pairing/claim` (with `code`): the new device */
export const DeviceRegistrationSchema = v.object({
    name: v.pipe(v.string(), v.trim(), v.minLength(1), v.maxLength(SYNC_LIMITS.MAX_DEVICE_NAME_CHARS)),
    kind: v.picklist(DEVICE_KINDS),
    code: v.optional(v.pipe(v.string(), v.maxLength(20))),
});

/** Answer of `POST /accounts` and `POST /pairing/claim` */
export const DeviceCredentialsSchema = v.object({ token: v.pipe(v.string(), v.maxLength(100)), deviceId: DeviceId });

export type DeviceCredentials = v.InferOutput<typeof DeviceCredentialsSchema>;

/** Answer of `POST /pairing` */
export const PairingCodeSchema = v.object({ code: v.string(), expiresAt: Count });

/** A device of the account */
const DeviceSchema = v.object({
    id: DeviceId,
    name: v.string(),
    kind: v.picklist(DEVICE_KINDS),
    created: Count,
    seen: Count,
});

export type SyncDevice = v.InferOutput<typeof DeviceSchema>;

/** Answer of `GET /devices`: the devices, and which one asked */
export const DeviceListSchema = v.object({ devices: v.array(DeviceSchema), self: DeviceId });
