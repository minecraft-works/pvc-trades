---
name: contract-change
description: Use when changing anything another program relies on - a sync message, collection or limit, a device or pairing body, reported shops, the shop deals, map art reports or the map art index, the collectables reports and their rules (SERVER_ITEM_RULES), a shared constant (arrival, presence, pacing, rate limits) or the route order (route-optimizer.ts, cart-order.ts, static-route.ts) - so src/contracts, docs/contracts, the Workers and the game mod (minecraft-works/pvc-trades-mod) change together.
---

# Contract change

The web repository owns the contract ([ADR-051](../../../docs/adr/051-contracts.md)).
The game mod (minecraft-works/pvc-trades-mod) builds against it and checks
its copies in CI, so a contract change is one change in both repositories.

| Part | Where |
|------|-------|
| Schemas (Valibot) | `src/contracts/`: `sync-messages`, `sync-values` (collections, their schemas and limits), `sync-devices`, `sync-tokens`, `limits` (`SYNC_LIMITS`, `RATE_LIMITS`, `MAP_ART_PACING`), `route` (arrival), `reported-shops`, `collectables`, `map-art-reports`, `map-art-piece-key`, `map-art-index`, `map-colors`, `shop-deals`, `primitives`. They import only Valibot and each other |
| Prose and examples | `docs/sync-protocol.md` (+ `docs/sync-protocol/examples/`), `docs/shop-deals.md` (+ `docs/shop-deals/example.json`), `docs/map-art.md` (+ `docs/map-art/example-index.json`) |
| Generated | `docs/contracts/`: a JSON Schema per contract, `constants.json`, `route-vectors.json`, `cart-order-vectors.json`, `static-route-vectors.json` (`npm run contracts:generate`) |
| Mod copies | `src/test/resources/{sync-protocol/examples,shop-deals,map-art,contracts}/`, pinned by `contract.ref`; `mod-contract.yml` opens their pull request |

## 1. Decide: compatible or breaking

- **Compatible**: a new optional field, a new message type, a new
  collection, a looser limit. Readers ignore fields, message types and
  collections they don't know, so an older reader keeps working.
- **Breaking**: a removed or renamed field, a changed meaning or unit, a
  tighter limit. It gets a new version (`SYNC_PROTOCOL_VERSION` in `hello`,
  a document's `v`); the server keeps accepting the old one until no
  released mod sends it. Protocol version 1 must keep working.
- A changed constant or route vector is a behaviour change of both
  programs: release them together.

## 2. Change the web side

1. Change the schema in `src/contracts/`. A new schema that the mod reads or
   sends gets an entry in `scripts/contracts/contract-schemas.ts`; a new
   shared number in `scripts/contracts/contract-constants.ts`.
2. **A store that syncs** is a collection in `src/contracts/sync-values.ts`
   (schema and limit; the sync Worker bundles the same file, so a change
   there redeploys it: `deploy-workers.yml` watches `src/contracts/**`) with
   an adapter in `src/sync/sync-stores.ts` (read as entries, write from
   entries, its change listener). The store must tell listeners about every
   change (`onChange`), and writing it from sync must not count as the
   user's change (the client's `isApplying()`). A client ignores entries of
   a collection it doesn't know (the server's messages read any `c`); `ops`
   take only known collections, so a new collection goes into the Worker
   first (deploy it), then into the page and the mod (ADR-045 section 3).
3. **The route order** is computed the same way in the mod: a change to
   `routing/route-optimizer.ts`, `cart/cart-order.ts` or
   `cart/static-route.ts` needs the same change in the mod's port
   (`StaticRoute`, `CartOrder`, `RoutePlanner`), and new vectors.
4. Update the prose (`docs/sync-protocol.md`, `docs/shop-deals.md`,
   `docs/map-art.md`) and add or change the examples. Every example is
   validated by `src/contracts/contract-examples.test.ts` (a new example
   name needs a prefix in its `SCHEMAS`; an example of what a newer device
   may send matches `FUTURE`); every message type and collection needs an
   example.
5. `npm run contracts:generate` and commit `docs/contracts/` with the change;
   `scripts/contracts/contract-files.test.ts` fails when it is stale.
6. Tokens never go in URLs or telemetry. Every message costs the
   account-wide Workers budget (ADR-054): say what a new one costs a day.
7. `npm run check`, and the scenarios of the feature (`features/device-sync.feature`,
   `game-mod-position.feature`, and the map art scenarios of
   `features/steps/map-art-world.steps.ts`: they run the real Workers in the
   test process).

## 3. Change the mod

When the change reaches `main`, `.github/workflows/mod-contract.yml` copies
`docs/{sync-protocol/examples,shop-deals,map-art,contracts}/*.json` (the
folders of the mod's `ContractDriftTest.FOLDERS`, less its `NOT_COPIED`) into
the mod's `src/test/resources/`, sets `contract.ref` to the pushed commit and
opens a pull request there from the branch `contract/sync`, or adds a commit
to the open one (ADR-056). Its CI then fails where the mod needs porting.
Without the `MOD_REPO_TOKEN` secret the workflow only leaves a notice: do
steps 1 and 2 by hand.

In the mod repository (its own `AGENTS.md` and `sync-protocol` skill have
the details), on that pull request's branch:

1. Set `contract.ref` to the web commit with the change (done by the workflow).
2. Copy the web's `docs/{sync-protocol/examples,shop-deals,map-art,contracts}/*.json`
   into `src/test/resources/` with the same layout (done by the workflow).
3. Add a new example to the mapping in `ContractSchemaTest` (`EXAMPLES`,
   `NEWER` for what a newer device sends, `VALUES`, `DOCUMENTS`); a schema
   the mod neither sends nor reads goes in its `UNUSED`. A web example the
   mod deliberately skips goes in `ContractDriftTest.NOT_COPIED`, a new
   contract folder in `ContractDriftTest.FOLDERS`.
4. Port the change: pure code in `sync/`, `route/` and the other pure
   packages, with tests that read the copied examples. `ContractConstantsTest`
   compares the mod's numbers with `constants.json`; `RouteVectorsTest`
   replays the route, cart order and static route vectors; outgoing-message
   tests call `Contracts.assertValid`.
5. `gradlew build -PwebDocs=<web repo>/docs`: `ContractDriftTest` fails on
   any difference, a missing copy, or a copy the web no longer has (CI
   always runs it at `contract.ref`).

## 4. Release order

Worker first (a new collection, message or limit), then the page, then the
mod release. A breaking change waits until no released mod sends the old
version before the server drops it.
