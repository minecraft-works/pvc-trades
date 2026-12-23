# ADR-068: The Device List Pushed, and Pairing Codes That End

## Status
**Implemented** - 2026-12. Builds on ADR-045 (device sync) and ADR-067
(state kept for its owner, loads that recover). If another branch also takes
number 068, this one is renumbered on merge.

## Context

The Sync dialog's "Add a device" showed a code, and the devices of the
account, as they were when the dialog asked for them:

- **A code that had ended still showed.** A code works once, for five
  minutes. The dialog kept showing it, with "Works once, until 14:05", long
  after: a player who came back to it typed a dead code on the other device
  and got "That code is wrong, used or expired".
- **A device that joined didn't show.** Pairing is done on two devices at
  once: the code on the laptop, typed on the phone or in the game. The
  laptop's dialog kept the code and the old list until it was closed and
  opened again; nothing said the pairing had worked.
- **A device removed elsewhere stayed listed** in every other open dialog.

Polling `GET /devices` while the dialog is open would cost a Worker and a
Durable Object request per poll and still be late. The account's Durable
Object already holds every connected device's socket, and every change of
the device list goes through it (`/register` when a code is claimed,
`DELETE /devices/<id>`).

## Decision

### 1. The server says when the devices changed

The account's Durable Object sends a `devices` message to the account's
connected (authenticated) devices whenever its device list changes:
`{ "type": "devices", "joined": "<device id>" }` after a device paired with a
code, `{ "type": "devices", "removed": "<device id>" }` after one was removed
(that device's own sockets get `revoked` and close, as before). Both fields
are optional: a reader that finds neither (a newer server's change, a rename
one day) asks for the list again. The message is a signal, not the list: the
list stays `GET /devices`, with its own authentication, so a socket carries
no device names it didn't before and the message stays a few bytes.
`src/contracts/sync-messages.ts` defines it (`DevicesChange`);
`docs/sync-protocol.md` and its examples document it.

**Compatibility.** Protocol version 1 promised that clients ignore message
types they don't know (`server-unknown-type`): the web page's
`readServerMessage()` drops a message no variant of its schema reads, and the
mod's `SyncSession.receive()` answers an unknown type with no reaction. So no
version 1 client breaks, and nothing needs a new protocol version or a
capability in `hello`: an older page or mod simply keeps its list until it
asks again, as before. `sync-messages.test.ts` reads the new message with the
schema before it (without `devices`), and the mod's tests read the example.

### 2. A code ends when a device joins with it, or when it expires

An account has one pairing code at a time (a new one ends the previous,
ADR-045), and `/register` is reached only by claiming a code, so a `joined`
means the shown code is used up, whichever device made the code that was
claimed. The dialog closes it and says "<name> was added with the code."
above "Add a device" for another.

A code shown expires on the device's own clock: `PAIRING_CODE_TTL_MS` after
the request for it started, never later than the server's `expiresAt` (which
is on the server's clock: a device whose clock is off would show a live code
as expired, or a dead one as live). The dialog then says "The code expired"
with a **New code** button; nothing is asked for until it is pressed.

The code, its state (`none`, `shown`, `expired`, `used`) and the one timer
that ends it live in `PairingCode` (`src/sync/sync-dialog-state.ts`, pure,
with its timer injectable), held by the account's state of ADR-067 §1. Every
change goes through it and cancels the timer of the code it replaces; the
dialog clears it on closing, and `#account()` clears the old account's when
another takes its place, so no timer outlives what it times. The timer is a
plain `setTimeout`, so the scenarios run it on `page.clock`.

### 3. An open dialog lists the change through its usual states

The sync service exposes the message as an event (`onDevicesChanged`). An
open Sync dialog asks for the list again through its `loading`, `listed` and
`failed` states (ADR-067 §2), unless the list it shows already shows the
change (`showsChange()`): a device that removes another drops it from its
own list at once on the 204 (`withoutDevice()`), so the `devices` it is sent
too costs no request. The latest request for the list wins: an answer to an
earlier one is dropped, so a change during a load is never hidden by the
load's older answer. A closed dialog ignores the message: opening it lists
the devices anyway.

## Cost (ADR-054)

The message is sent from the request that changed the devices (the claim's
`/register`, the `DELETE /devices/<id>`): outgoing WebSocket messages are no
Durable Object requests, so it costs nothing of the 100k a day; one message
per connected socket per change (at most 30 sockets an account). What it
causes is one `GET /devices` (a Worker request and a Durable Object request,
reading the account's device rows: at most 10) per open Sync dialog that
doesn't show the change yet, per change. Device changes are rare (a pairing
or a removal); even 1,000 a day, each seen by an open dialog, are 1,000
Worker and 1,000 Durable Object requests: 1 % of each daily limit. The
removing device's own dialog costs no request (it drops the device itself),
one GET fewer than before, when it always asked for the list again.

## Alternatives

- **Poll `GET /devices` while the dialog is open**: a request every few
  seconds per open dialog, still late, for an event the server already sees.
- **Send the whole list in the message**: device names on every socket of
  the account, and the list's schema twice; the list as `GET /devices` is
  already authenticated and cached nowhere.
- **Only send `devices` to clients that declared support in `hello`**: no
  version 1 client is harmed by an unknown type (the protocol's promise,
  tested on both sides), so a capability would add state for nothing.
- **Echo the claimed code in `devices`**: tells exactly which code was used,
  but puts a code on every socket of the account; one code per account makes
  `joined` enough.
- **Expire the code by the server's `expiresAt`**: wrong on a device whose
  clock is off.

## Consequences

- An open Sync dialog shows a device that joins or is removed within a
  moment, on every device of the account that is online, and a code that
  ends says why: used, or expired with New code.
- A code ended by a new code made on another device still shows until it
  expires: the pairing directory, not the account, knows of that, and
  telling it would cost a Durable Object request per code. Joining with it
  says the code is wrong.
- Guarded by `workers/sync/sync-account.test.ts` ("device list changes"),
  `src/sync/sync-dialog-state.test.ts`, the client's and service's tests, the
  contract tests, and the scenarios "A pairing code that expired says so, and
  New code makes another with the keyboard", "A device that joins while Sync
  is open is listed, and the code it used closes" and "A device removed on
  another device leaves the list of an open Sync"
  (`features/device-sync.feature`).
