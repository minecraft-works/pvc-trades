# ADR-067: State Kept for What It Is About, and Loads That Recover

## Status
**Implemented** - 2026-12. Found in a UI audit of device sync, sharing, the
PWA and slow or failing networks (desktop and phone). Builds on ADR-045
(device sync), ADR-021 (lazy loading) and ADR-066 (UI state through
redraws). If another branch also takes number 067, this one is renumbered on
merge.

## Context

The audit drove the app with scripts, with the sync server, the history
Worker and the network failing or slow, and found the same few causes behind
several glitches:

- **A dialog kept what it showed for one account under another.** The Sync
  dialog held the pairing code it made, the device list and the last error
  in one state for the dialog's life. "Stop syncing here", then "Turn on
  sync" (a new account) showed the old account's code under "Add a
  device": a code that pairs a device with the account this browser had
  just left. Being removed from another device, or joining another account,
  did the same.
- **A list that couldn't be loaded said "Loading…" for ever.** The Sync
  dialog's device list showed "Loading…" until the list came; when the
  request failed it stayed, with no way to ask again but closing the
  dialog.
- **Offline, sync said "Synced".** The sync socket learnt of a lost network
  only from a close, which a dropped network often never sends (a train, a
  phone's Wi-Fi gone): the dialog said "Synced" for minutes while nothing
  could be sent.
- **A load that failed once failed for the rest of the visit.** The
  Collectables view kept its texture index, each item texture and what the
  game mods saw as promises made once: offline at the first look, the
  cards showed letters until the page was reloaded, however often the view
  was shown again online. The map art client had the right rule (a failure
  is forgotten) in a helper of its own.
- **An error with no way to try again.** The Art view said "Couldn't load
  the map art. Check your connection and try again." with nothing to try
  again with.

## Decision

### 1. What a dialog shows of something is kept for that thing

The Sync dialog's state is split by what it is about: the dialog's own (a
request running, the code typed) and the account's (`AccountState`: the code
made for it (a `PairingCode` with the timer that ends it, ADR-068), its
devices, a failed request's words, a delete waiting for its
confirming click), kept with the device id it was made for. The dialog reads
it through `#account()`, which starts an empty one whenever the device's id
in its account changed (sync turned off, turned on anew, another account
joined, the device removed). So nothing has to remember to clear it, and an
answer that arrives for the account left (a device list) is dropped. The same
rule holds wherever a view or dialog shows something of an owner that can
change under it: key its state by that owner, never clear it by hand on the
ways out.

### 2. A list that can't be loaded says so, and can be asked for again

A list loads in three states, `loading`, `listed` and `failed`, never two
(an undefined list was both "loading" and "failed"). A failed one says so
in the dialog with a "Try again" button, and is asked for again by itself
when the connection comes back (the sync connection going online). The Sync
dialog's device list is also asked for again, through the same states, when
the server says the account's devices changed (ADR-068); the latest request
wins.

### 3. The browser's word on the network counts

A connection that lives on (the sync socket) listens to the browser's
`offline` event as well as to its own close: offline, it closes the socket
at once (the page says Offline), makes no tries that can't succeed, and
opens again on `online`. A drop the browser doesn't notice is still caught
by the close and the backoff.

### 4. Data loaded once forgets a failure

Data a view loads once and shares (the map art index, pictures, colour
signatures and groups; the item texture index and each texture; what the
game mods saw; the mapping rules undone) goes through one helper,
`LoadCache` (`src/load-cache.ts`): a load per key, shared while under way
and kept once it succeeded; one that throws or gives nothing is forgotten
(by the load that failed, so a value put in meanwhile stays), so the next
call loads again. It is to data what `loadOnce()` is to code chunks. A
failure is told by the load that failed, not by every card waiting for it,
and a view tries again when it shows again (the Collectables view draws the
cards still showing letters, and adds what the game mods saw when it comes;
the Art view paints again the photos whose picture failed, left unpainted by
`paint()` in `map-art-placed-view.ts`).
A promise kept in a module variable (`x ??= fetch…`) is not used for data.
What can't start without a value and must not give up after a failure waits
with `whenLoaded(key)`, which settles when any later load of the key
succeeds: the rows' map art icons and the Map Art tab's count, which came
only from the load at the start, now come when the view's Try again (or a
load once the browser is back online) brings the index; before, the rows
stayed without icons for the visit.

### 5. A failure the player waits for can be tried again from where it is told

A view or dialog body that says a load failed offers "Try again" right
there (the Art view's `failedTemplate()`, the Sync dialog's device list),
which shows the loading state and loads again.

## Consequences

- Turning sync on anew, leaving or being removed shows only what belongs to
  the account in use; a late answer for another account never lands.
- Guarded by the scenarios "The devices that can't be listed say so, and Try
  again lists them", "Sync turned on anew shows nothing of the account this
  browser left" and "A browser that goes offline says so at once, though its
  socket never closed" (`features/device-sync.feature`), `src/load-cache.test.ts`,
  "Pictures that couldn't be had at first are drawn when the view shows
  again" (`features/collectables.feature`) and "A Map Art page that couldn't
  load its pictures loads them with Try again" (`features/map-art-rows.feature`:
  the rows' icons come with it).
- A failure costs a request again at the next look, not at once: nothing
  retries on a timer, so a host that is down sees no more requests than
  the player's own looks.
