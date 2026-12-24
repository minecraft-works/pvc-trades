# Shop deals, version 1

Every shop's tradable offers with their Deal %, for the PVC Trades game mod
(minecraft-works/pvc-trades-mod), which shows them next to the shops. Why it
works this way: [ADR-046](adr/046-shop-deals-for-the-mod.md). The schema is
`ShopDealsSchema` in
[`src/contracts/shop-deals.ts`](../src/contracts/shop-deals.ts) (a contract,
[ADR-051](adr/051-contracts.md); as JSON Schema:
[`contracts/shop-deals.schema.json`](contracts/shop-deals.schema.json)); the
snapshot job builds the document in
[`scripts/history/shop-deals.ts`](../scripts/history/shop-deals.ts). The
[example](shop-deals/example.json) is validated by
`src/contracts/contract-examples.test.ts`. The mod's tests should read the
same files.

**Compatibility:** a reader of version 1 (`"v": 1`) must ignore fields it
doesn't know. A change it can't ignore gets a new version.

## Request

`GET https://pvc-history.minecraft-works.workers.dev/shop-deals` (the
`historyUrl` of `public/config.json`), no query. Send the `ETag` of the last
answer as `If-None-Match`: the answer is 304 until the next hourly snapshot.
`Cache-Control: public, max-age=600`; asking more than once every 10 minutes
gains nothing. About 0.7 MB of JSON, 75 kB compressed (send
`Accept-Encoding: gzip`). Before the first snapshot with shop deals:
`{ "v": 1, "at": 0, "shops": [] }`.

## Document

| Field | Value |
|-------|-------|
| `v` | `1` |
| `at` | The snapshot it was made from (unix seconds, on the hour) |
| `shops` | One per shop that has a tradable offer |
| `shops[].x`, `y`, `z` | The shop's place, whole blocks |
| `shops[].world` | `overworld`, `the_nether` or `the_end` |
| `shops[].shop`, `owner` | The shopkeeper's name tag and the owner, when known |
| `shops[].offers` | The offers in stock whose chest is not full (ADR-038), in the shop's order |
| `offers[].item`, `amount` | What one trade gives, as the app names it (a renamed item: `Dirt “Diamond”`) |
| `offers[].type`, `name` | The same item as the shop feed writes it: its type (`FILLED_MAP`) and custom name (missing for none), to compare with items in the game ([ADR-049](adr/049-map-art-pictures.md)) |
| `offers[].costs` | 1–2 `{ name, amount }`: what one trade costs |
| `offers[].stock` | Items in stock; missing for the admin shops, which never run out (ADR-024) |
| `offers[].deal` | Deal %: the price against the usual price, in whole percents (−18 is 18 % cheaper); missing when the app shows none |
| `offers[].good` | `true` a good deal, `false` a bad one, missing neutral |
| `offers[].estimate` | `true`: a thin market, shown as "≈" and never a deal (ADR-019, ADR-037) |
| `closed` | The places (`x`, `y`, `z`, `world`) of the other shops: nothing tradable, no stock, every chest full, or no trades at all. With `shops` they are every shopkeeper the website knows, so the mod can point out one it doesn't (a server shop to add, ADR-048). Missing in documents from before |

The stock is as of `at`: up to an hour old. The Deal % is the app's own
(ADR-018, ADR-037), calculated by the snapshot job with the app's pipeline.
Hidden shops are a personal view (ADR-042) and are included.
