# ADR-031: Share Links for Carts

## Status
**Implemented** - 2026-11

## Context

Players plan a shopping run (a beacon's materials, a trip through five shops)
and want to send it to a friend in Discord. The friend should get the same
trades in their own cart, with the prices as they are now, and opening the link
must never change their cart without asking.

## Decision

### 1. The cart travels in the URL fragment

`https://…/pvc-trades/#cart=<version>.<payload>`

The fragment is never sent to a server or in a `Referer`, and it is separate
from the search parameters that url-sync owns (ADR-023), so the two cannot
collide. Nothing is stored: there is no short-link service to run or abuse.

### 2. A versioned format

| Prefix | Payload |
|--------|---------|
| `1z.` | base64url(deflate-raw(JSON)), made with `CompressionStream` |
| `1j.` | base64url(JSON), when the browser has no `CompressionStream` |

The JSON is `{ "i": [[tradeKey, quantity], …], "o": [stop order], "n": title }`.
`i` holds `getTradeKey` keys (public shop coordinates and item names), `o` (stop
order, indexes into `i`) and `n` are optional. `o` is reserved: links carry it
and decoders validate it, but nothing creates or uses it yet (see below).

Decoders accept both prefixes. **Compatibility promise:** decoders keep
accepting version 1 links; a format change gets a new version prefix.

### 3. Limits, because a link is external data

`SHARE` in `src/cart/share-limits.ts` (kept out of `constants.ts`, whose content all lands in the
initial bundle): up to 60 trades, keys up to 200 characters,
quantities 1–9999, titles up to 60 characters, links up to 6000 characters
(a typical 20-trade cart is about 700), and at most 64 kB inflated. The inflate
limit is enforced while reading the `DecompressionStream`, which is cancelled on
overflow, so a zip bomb never grows in memory. The payload is validated with
Valibot `safeParse` (zod/mini until ADR-039). Decoding never throws: any
failure is "invalid link".
Sharing refuses carts the format cannot hold, and shows a warning above 2000
characters because some chat apps cut long links.

### 4. Opening a link always asks

On load, `takeShareFragment()` reads `#cart=…` and removes it with
`history.replaceState` **before url-sync starts**, so no history entry holds
it and Back never imports it again. A link pasted into an open tab
(`hashchange`) is handled the same way. The link waits for the shop data, then
a dialog lists the trades:

- unchanged trades;
- trades whose key is gone but whose shop still sells the same result with the
  same extras (lore, enchantments, shulker contents: the `#hash` of the key): the
  price or amount changed, the current trade is offered (shown "was …");
  a replacement is only used when it is unambiguous;
- trades no longer sold.

With an empty cart the choices are **Import** and Cancel; with items in the cart
**Replace cart (N)**, **Add to cart** and Cancel. An invalid link shows a toast
and changes nothing. If the lazy code cannot load, the link (already removed from the
address) is kept in memory and a toast offers **Retry**.

### 5. Share button

`#share-cart` in the cart dialog's header (hidden while the cart is empty) uses
the system share sheet when the browser can share a URL, else copies the link
and confirms with a toast, else shows the link in a field to copy. The field goes
away when the cart changes or the dialog closes.

### 6. Lazy code

Only the fragment check, the `hashchange` listener and one click handler on the cart
dialog are in the initial bundle (`src/app/share-setup.ts`, about +0.4 kB brotli). Everything
else is one lazy chunk (`src/app/share-lazy.ts`: codec, resolver, share handler, link
handler, import dialog), loaded on first use (ADR-021); a link in the address starts loading
it at once, in parallel with the shop data. The link handler waits for the data loader's
`whenFresh()`: when the visit starts with the service worker's stored copy (ADR-026), that
waits for the refresh that follows, so a link is matched with the trades sold now.

### Not built yet: stop order

The format reserves `o`. Pinning the order needs a persisted pinned order in the
cart store, a route optimiser that keeps it, and clearing it when the cart
changes. It is a separate change.

## Alternatives

- **Short links** from a Worker: need storage, expiry and abuse handling, and
  make the app depend on another service.
- **A query parameter**: collides with url-sync, which rewrites the query on
  every search, and is sent to servers and in referrers.
- **Plain JSON or a library for compression**: the links would be 3–4× longer,
  or add a dependency (ADR-021); `CompressionStream` is built in.

## Consequences

- Links are public data: they list shop coordinates and items, no player
  identity.
- A link from a future version is reported as invalid rather than guessed at.
- Telemetry (ADR-028) must never read `location.hash`.
