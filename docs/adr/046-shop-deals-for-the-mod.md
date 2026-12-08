# ADR-046: Shop Deals for the Game Mod

## Status
**Implemented** - 2026-12

## Context

The game mod (minecraft-works/pvc-trades-mod, ADR-045) shows the cart's route
in the game. Players want to see the deals of every shop next to the shop in
the game too: what it sells, the price, the stock and the Deal %.

The mod has no shop data. The raw feed (`pvc-shops`, ~2 MB, 134 kB
compressed) is not what the app shows: the shop data pipeline (ADR-032)
names items with the mapping rules, reads shulker contents and renamed
items, works out full chests (ADR-038), and the Deal % comes from the
valuation (ADR-018, ADR-019, ADR-037). Porting that to Java would give two
copies that drift apart, and trade keys hash the processed names, so the
mod could not even match a Deal % to a raw trade.

The hourly snapshot job (ADR-029) already runs that pipeline in Node, with
the app's own code, and the history Worker serves its results.

## Decision

### 1. The snapshot job publishes the processed offers

`scripts/history/shop-deals.ts` builds one JSON document from the job's
trades and deviations: every shop with a tradable offer (in stock, chest not
full), its place (worlds as `overworld`/`the_nether`/`the_end`, like the sync
protocol), name tag and owner, and per offer the item and amount as the app
names them, the costs, the stock (none for admin shops, ADR-024), the Deal %
in whole percents, whether it is good or bad, and whether it is an estimate.
Its format is [docs/shop-deals.md](../shop-deals.md), with an example the
unit test validates; the mod's tests read the same file.

### 2. Stored as one row, served as is

Migration 0005 adds `shop_deals`, one row: the snapshot time and the
document's text (~0.7 MB; D1 allows 2 MB a row). The job writes it in the
first complete run of an hour, before the snapshot row, so a run that fails
halfway is completed by the next one, like the new trades (ADR-034). One row
written an hour.

`GET /shop-deals` on the history Worker reads the row's time, and the text
only when the isolate does not hold that snapshot's text yet, and returns the
text unparsed: parsing 0.7 MB of JSON could exceed the Free plan's 10 ms of
CPU. The entity tag changes per snapshot; with `max-age=600` the edge cache
answers repeats, and the mod asks with `If-None-Match` and gets 304 until
the next snapshot. Cloudflare compresses it to ~75 kB.

## Alternatives

- **The mod reads the raw feed and ports the pipeline and valuation**: two
  implementations of the app's core, and no way to match trade keys.
- **The mod reads the raw feed for stock and the job publishes Deal % by
  trade key**: same problem, the mod can't compute the keys.
- **A row per offer**: ~5,000 rows written an hour, beyond the D1 Free
  plan's 100k writes a day.
- **KV or R2**: new bindings and resources for one document a D1 row holds.

## Consequences

- The stock the mod shows is up to an hour old; the Deal % moves slowly anyway.
- Each mod asks at most every 10 minutes: ~150 Worker requests a day for a
  player in the game all day (most answered by the edge cache, which still
  counts as a request), and one D1 row read per Worker run.
- Hidden shops (ADR-042) are a personal view of the web app: the document
  has every shop, and the mod does not know which ones a player hid.
- A change to the document's format needs `SHOP_DEALS_VERSION` and the
  Worker's version raised together, and the mod updated.
