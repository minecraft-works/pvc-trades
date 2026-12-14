# ADR-051: Contracts as Code

## Status
**Implemented** - 2026-12. Shared by the website, the Workers, the scripts
and the game mod (minecraft-works/pvc-trades-mod).

## Context

The website, five Cloudflare Workers, the hourly snapshot job and the game
mod exchange JSON (device sync, ADR-045; reported shops, ADR-048; shop deals,
ADR-046; map art, ADR-049) and must agree on numbers (a stop is reached
after 5 s within 4 blocks, presence at most every 250 ms, 30 map art
requests a minute) and on the route's order (ADR-004, ADR-050).

Until now the schemas lived in `src/sync/sync-protocol.ts` (600 lines:
messages, values, limits, reported shops, map art, tokens), the map art
index in `src/map-art/map-art-index.ts` beside its lookup, the shop deals
schema in a script. Workers imported them from wherever they were, so
`workers/shops` pulled the whole sync protocol for one schema. The shared
numbers were written three times (TypeScript, Java, `wrangler.toml`), the
route vectors existed only in the mod, and the mod's copies of the examples
had drifted (a route without `mode`, an index without `first`).

## Decision

### What a contract is

A **contract** is anything another program reads or writes that this
repository defines: a message, an HTTP body, a stored document, a constant
both sides must use, or an algorithm both sides implement (the route's
order). Contracts live in `src/contracts/`, one file per domain:

| File | Contract |
|------|----------|
| `sync-messages.ts` | WebSocket messages, `SYNC_PROTOCOL_VERSION`, how a client reads a server message |
| `sync-values.ts` | Collections, entries, their values and `parseValue` |
| `sync-devices.ts` | Accounts, pairing and devices over HTTP |
| `sync-tokens.ts` | Tokens and pairing codes |
| `limits.ts` | `SYNC_LIMITS`, the Workers' `RATE_LIMITS`, `MAP_ART_PACING` |
| `route.ts` | `ARRIVAL_DISTANCE`, `ARRIVAL_DWELL_MS` |
| `reported-shops.ts` | `POST /shops` |
| `map-art-reports.ts` | `POST /map-art`, `/piece`, `/seen`, `/groups`, `/bundles` |
| `map-art-piece-key.ts` | The text a larger picture's key hashes (apart, so the Map Art page doesn't carry the report schemas) |
| `map-art-index.ts` | `GET /map-art` |
| `map-colors.ts` | The game's map palette and the picture format |
| `shop-deals.ts` | `GET /shop-deals` |
| `primitives.ts` | Numbers, names, worlds, blocks and hashes the others share |

The files are pure: Valibot and each other, nothing else (no DOM, stores,
fetch or other app modules). `npm run lint:deps` enforces it
(`contracts-only-contracts`), and that `workers/**` imports from `src/` only
the contracts and the pure modules its tests use (`workers-only-contracts`).
There is no barrel: import from the file that defines a symbol.

### Generated artifacts

`npm run contracts:generate` (`scripts/generate-contract-schemas.ts`) writes
`docs/contracts/`:

- `*.schema.json`: a JSON Schema (draft 2020-12) per message, body, value
  and document, made with `@valibot/to-json-schema` from the input side of
  the Valibot schemas. Objects allow unknown fields, as the protocol does.
  Checks across fields (`v.check`: a map art link has all of its fields or
  none, a piece's cells fill width × height) and trimming are not in JSON
  Schema; they stay in the Valibot schemas and the docs. Any other action
  that can't be converted fails the generation.
- `constants.json`: the shared numbers under their names in the code
  (`ARRIVAL_DWELL_MS`, `SYNC_LIMITS`, `RATE_LIMITS`, `MAP_ART_PACING`, …).
- The route vectors (below).

A unit test (`scripts/contracts/contract-files.test.ts`) generates them in
memory and fails when a committed file differs or an extra file is there; it
also checks that `workers/sync/wrangler.toml`'s `[[ratelimits]]` equal
`RATE_LIMITS`. Every example (`docs/sync-protocol/examples/`,
`docs/shop-deals/example.json`, `docs/map-art/example-index.json`) is
validated against its Valibot schema (`src/contracts/contract-examples.test.ts`).
The examples stay where they are: the mod copies them from those paths.

### Route vectors

Inputs and the order the website computes for them, one vector per line of
a JSON array (the mod's `optimizer-vectors.json` format):

| File | Code | A vector |
|------|------|----------|
| `route-vectors.json` | `computeOptimalOrder` (`routing/route-optimizer.ts`) | `{ origin, points, order }`: `origin` `{ x, z, world }` or `null` (spawn), `points` `[x, z, world]`, `order` indices into `points` |
| `cart-order-vectors.json` | `orderCartItems` (`cart/cart-order.ts`): the dynamic route | `{ origin, points, steps, order }`: `steps[i]` the point's place in a flip's or chain's order, or `null` |
| `static-route-vectors.json` | `orderStatic` (`cart/static-route.ts`): the static route | `{ points, steps, saved, order }`: `saved` the saved order as indices into `points`, an index past them a trade no longer in the cart; duplicates count once |

The first 240 optimiser vectors are the mod's own (the website computes the
same orders), followed by edge cases: no point, one, ties (the earlier point
wins), points at one place, the Nether and the End, and the first stop that
2-opt keeps. The inputs are data: to add a vector, add a line with any
`order` and run `npm run contracts:generate`; the generator computes every
`order` again from the website's code, and the test fails until the
committed orders are the computed ones.

### Changing a contract (both repositories)

1. Change `src/contracts/` (and the docs: `docs/sync-protocol.md`,
   `docs/map-art.md`, `docs/shop-deals.md`, an example where one shows the
   change), run `npm run contracts:generate`, commit the regenerated
   `docs/contracts/` in the same commit.
2. In the mod, pull the contract files at the new commit (its fixture sync)
   and make its tests pass: its schemas, constants and route vectors tests
   read the same files.
3. Deploy the Workers before the mod relies on the change, and keep
   accepting what the released mod sends.

### Version rules

- **Additive** changes keep the version: a new optional field, a new message
  type, a new collection or key, a looser limit. Readers ignore fields and
  message types they don't know (a client drops them; the Worker answers an
  unknown message type `error` `invalid` and keeps the socket), so an older
  reader keeps working. The fixtures `client-unknown-type.json`,
  `client-unknown-field.json`, `server-unknown-type.json`,
  `server-unknown-field.json` and `client-hello-unsupported-version.json`
  pin this down for both test suites.
- **Breaking** changes get a new version: a removed or renamed field, a
  changed meaning or unit, a tighter limit. The sync protocol's version is
  `v` in `hello` (`SYNC_PROTOCOL_VERSION`), the documents' is their `v`
  (`SHOP_DEALS_VERSION`, the index's `v`). The server keeps accepting the
  old version until no released mod sends it; a `hello` with a version it
  doesn't speak is answered `error` `invalid` and the device may send
  `hello` again with an older one.
- A changed constant in `constants.json` or a changed route vector is a
  behaviour change of both programs: release them together.

## Consequences

- One place to read what another program may send or expect; the Workers
  bundle only the contract files they import.
- The mod can validate the examples and its own messages against the JSON
  Schemas, compare its constants with `constants.json` and replay the route
  vectors, instead of copying numbers by hand.
- `@valibot/to-json-schema` is a devDependency; nothing generated is in a
  bundle.
- The mod's static route (`StaticRoute`) is an exact port of the website's
  `orderStatic`: an open stop the plan lacks goes where it adds the least
  walking, after the fixed steps. It once put them after the plan's stops
  in the shortest order; the static route vectors describe the website, and
  the mod replays them (`RouteVectorsTest`).
