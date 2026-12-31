# ADR-037: Price Index Across Currencies

## Status
**Implemented** - 2026-12 (stages 1–3 of the plan: the price graph, the
Deal % with the cross-currency yardstick, and the tooltip sentence; the
history of the index and the extras are not). Amends
[ADR-018](018-trade-deviation-model.md) §3 and
[ADR-019](019-exchange-rate-model.md) §4 (what the Deal % compares with).
Amended by [ADR-069](069-reasonable-market-prices.md) (each market's base
price is the stock-weighted `reasonablePrice` blended with the 30-day EMA
from `/market-prices`, rather than the unweighted median).

## Implementation

- `src/valuation/price-graph.ts`: `buildMarketReferences()` fits the mixed
  price graph (Gauss-Seidel, inverse-variance weights) and gives every
  market a reference price and whether the graph knows its item from other
  markets (`informed`).
- `src/valuation/yardstick.ts`: `getTightRates()` (buy/sell ≤ ×1.5) and
  `buildYardsticks()` (each good's cheapest market in a tight currency).
- `src/search/deviation-calculator.ts`: the Deal % of decision 2 and 3; the
  emerald-value estimate stays for offers that fit no single market.
- `buildValuation()` builds all three; the price tables the worker posts
  carry them, and the page's `createDeviationLookup()`
  (`search/deviation.ts`) only looks up the worker's deviations. The
  calculator and the graph are not in the initial bundle (57.87 of 58 kB
  brotli, about +0.2 kB for the tooltip).
- `DeviationResult.basis` is `market` or `estimate` (was `same-currency` or
  `cross-currency`), and `yardstick` carries the cheaper currency, both
  prices in emeralds and the gap for the tooltip (`getDealDisplay()`).
- Constants in `PRICE_GRAPH` (`src/constants/thresholds.ts`). **k is fixed at 0.2 shops**
  (open question 7): estimating it on every refresh would take five extra
  fits for little change; re-estimate it with
  `npx tsx scripts/price-graph-main.ts` when the market changes.
- **Unchanged on purpose: the exchange rates, the exchange-rates dialog and
  the Flips** (ADR-019). They describe the money market (currency for
  currency), which the price graph only reads. The goods market's view of a
  currency ("1 Diamond buys goods worth ≈ 35 em") and flips through goods
  (buy a good in one currency, sell it for another) are stage 5, not built;
  flips through goods need a measurement against stock first.
- `getTrustedPairPrice()` became `getRequiredShops()`; `formatAmount()` and
  `currencyDisplayName()` moved to `formatting.ts` so the tooltip can use them.
- Tests: `price-graph.test.ts` (with a fast-check property: consistent
  prices are recovered exactly), `yardstick.test.ts`,
  `deviation-calculator.test.ts` (both directions, the ×1.5 rule, thin
  yardsticks, exchange offers, two-item costs) and the scenario
  `features/deal-across-currencies.feature`.
- On the data of 2026-11-28 the production code gives the prototype's G4
  numbers: golden carrot "64 for 1 Diamond" +389%, paper "32 for 16
  Emerald block" +408%, 102 deals. The whole pipeline takes about 230 ms in
  Node.

## Summary

1. **One number, the Deal %, answers "is this a good place to buy this item?" across currencies.** Each offer is compared with the cheapest currency for that item, converted at the exchange rate. Golden carrot "64 for 1 Diamond" goes from a green −75% to an orange **+389%**: emerald shops sell carrots for about 0.5 em, this offer costs 2.45 em each. It works both ways: paper is cheaper in diamond shops, so dear emerald offers for paper turn orange.
2. **Another currency is the yardstick only when it is clearly cheaper, at least ×1.5.** That covers the exchange shops' margin (144 em when you sell a diamond, 171 when you buy one) and the walk. Otherwise an offer is judged within its own currency, as today. Items sold in one currency don't change.
3. **The price graph behind it.** One mixed-effects least-squares fit over all 1,977 in-stock markets (Country-Product-Dummy regression with a random effect per market) gives every market a reference price: its own median, nudged towards the graph by shops / (shops + k), with k ≈ 0.2 shops from the data. Many shops: their median. One shop: mostly that shop. No shop: the graph's estimate, "≈", never a deal or an alert.
4. **Show it calmly: the Deal % plus one sentence in its tooltip,** when another currency is the yardstick: "Golden carrots are much cheaper in emerald shops: about 0.5 em each. This offer: 2.45 em each." No extra lines, panels or colours. The fixed number already shows the gap where players look; the sentence says why.
5. **Stage 1 runs client-side in the shop data worker** (≈ 80 ms): no Worker change, no `HISTORY_MODEL_VERSION` bump. Showing the goods rate per currency and a history of the gap can come later, if players want it.

## Context

The Deal column compares an offer with other offers **of the same item paid
in the same currency** (ADR-018 §3, `src/search/deviation.ts`). When that
pair has too few independent shops, it falls back to an estimate marked "≈":
both sides in emeralds via `getValue()`, which is the pooled median of buy
and sell values across all currencies, including transitive values (ADR-019 §4).

Currency markets for the same good are priced very differently, so the
percentages cannot be compared across currencies. Golden carrot (local
`public/data.json`, 2026-11-28):

| Offer | em per carrot | Deal now |
|---|---|---|
| A: 16 for 1 Emerald block | 0.56 | +14% (emerald median 0.49, 8 shops) |
| B: 64 for 1 Diamond | 2.45 | −75% (diamond median 1/16 Diamond = 9.81 em, 6 shops) |

At the graph rate (1 Diamond = 171 buy / 144 sell / 157 mid emeralds), A is
about 4× cheaper than B. Yet B shows as the deal and "Best per item" picks
it. B is cheap only compared with an expensive market: diamond shops charge
×20 what emerald shops charge for golden carrots.

ADR-018 and ADR-019 already saw this ("two economies", goods imply ≈ 41
em/diamond against a direct rate of 144). They kept cross-currency
judgements as estimates that never count as deals. This ADR measures how
big the effect is, checks whether the rates can carry a cross-currency
judgement, and compares ways to define a currency-independent reference.

**Data and reproduction.** One snapshot: `public/data.json` fetched
2026-11-28 with `npm run fetch-data`. It has 7,006 trades, 4,990 in stock,
`minIndependentShopsPerItem` 2 and `shopClusterDistance` 16. Every number
below comes from `npx tsx scripts/price-index.ts`
([script](../../scripts/price-index.ts)) or `npx tsx scripts/price-graph.ts`
([script](../../scripts/price-graph.ts)). Both run the app's own pipeline
(`processShopPayload`), valuation (`buildValuation`) and deviation
calculator, plus the unit-tested pure prototypes in
[scripts/price-index/](../../scripts/price-index/). The full output of both
is in the appendix; `--item <name>` (repeatable) prints the offers of other
items.

**Scope.** The index applies to in-stock, single-cost offers of a good paid
in a currency of the graph: 3,636 of the 4,990 in-stock trades. Shops buying
goods (208), barter (210), two-item costs (251) and currency exchange (176)
keep today's logic; 509 are unpriceable.

## Findings

### 1. The rates: one solid edge, everything else hangs off it

| Currency | Buy (em) | Sell (em) | Mid (em) | Buy / Sell | Via | Tight (≤ ×1.5) |
|---|---|---|---|---|---|---|
| Diamond | 171 | 144 | 157 | ×1.19 | direct | yes |
| Bb coin | 21.4 | 18 | 19.6 | ×1.19 | Diamond | yes |
| Netherite ingot | 24,624 | 10,368 | 15,978 | ×2.38 | Diamond | no |
| Gold ingot | 3.17 | 0.7 | 1.49 | ×4.54 | Diamond | no |
| Iron ingot | 1.39 | — | 1.39 | one side only | Diamond | no |
| Inactivity ticket | — | 288 | 288 | one side only | Diamond | no |
| Playtime certificate | 49,248 | 12,960 | 25,264 | ×3.8 | Diamond | no |

- **Emerald–Diamond is the only direct, trusted emerald market.** It has 13
  independent shops on the weaker side and a ×1.18 spread. Every other
  currency reaches emeralds through Diamond, so the graph is a star around
  Diamond.
- **Triangles.** 13 triangles have all three legs, but 12 of them include a
  direct market with a single shop. Those legs disagree by up to ×16.8
  (Diamond → Emerald → Gold ingot: 1,773 composed against 106 direct), so the
  graph is right not to trust single-shop edges. The one triangle with all
  legs trusted, Diamond → Netherite ingot → Playtime certificate (3 shops),
  agrees within ×0.91.
- **Arbitrage.** The only crossed direct market is Emerald ↔ Gold ingot, with
  one shop per side (buy 4, sell 32 gold per emerald). That is an ×8 flip on
  paper, and the graph ignores it (fewer than 3 shops). Every trusted market
  has Sell ≤ Buy.
- **Block ↔ base.** All 22 in-stock block↔base exchanges are at exactly 9:1
  (18 Emerald, 3 Gold, 1 Diamond), so `toBaseUnit()`'s ×9 matches the market.
  Goods priced both in a block and in its base cost ×1.13 (Emerald) and ×1.5
  (Diamond) more per base unit in blocks, at the median. The IQR is wide
  (×0.5–×4.29), which reflects lot sizes as in ADR-019 finding 2, not a
  wrong conversion.
- **Rate sensitivity.** Using Diamond's buy or sell rate instead of the mid
  moves any converted price by at most ±9%. The market differences below are
  ×2 to ×60, so the choice of rate cannot flip a verdict for Diamond. For
  Gold (×4.5), Playtime certificate (×3.8) and Netherite (×2.4) it can, which
  is why they are left out (summary point 2).

### 2. Two economies, and why

At the exchange rate, goods cost a lot more in diamonds than in emeralds:

| Currency | Items with trusted markets in both | Graph rate (em) | Rate implied by goods, median (IQR) | Premium |
|---|---|---|---|---|
| Diamond | 81 | 157 | 36.6 (15.4–86.4) | ×4.29 |
| Bb coin | 8 | 19.6 | 9 (5.4–38.3) | ×2.18 |

Is the premium a small-unit effect? 48% of diamond-priced offers (970 of
2,026) cost exactly 1 Diamond or 1 Diamond block, which suggests it.
Bucketing by one market's price alone favours regression to the mean,
though, so the table buckets both ways:

| Price per unit (em) | By emerald price: items | Diamond / emerald, median (IQR) | By diamond price: items | Diamond / emerald, median (IQR) |
|---|---|---|---|---|
| < 0.1 | 8 | ×38.6 (×5.45–×62.8) | 3 | ×1.09 (×0.91–×3.45) |
| 0.1–1 | 40 | ×4.29 (×3.33–×10.8) | 14 | ×1.55 (×0.52–×3.88) |
| 1–10 | 31 | ×2.38 (×1.09–×6.13) | 52 | ×4.29 (×2.23–×8.74) |
| 10–100 | 2 | ×1.39 | 9 | ×8.99 (×4.36–×18.8) |
| ≥ 100 | 0 | — | 3 | ×17.4 |

The two bucketings show opposite trends, so the trend comes from noise in
the bucketing side, not from the price level. The slope fitted in "Graph
index" below is also about 1 (1.13). The overall premium of about ×4 is
real; why diamond shops price this way is not something the data shows.

Conclusion: the gap is **structural and real, not a rate error**. A player
holding a diamond can sell it for 144 emeralds at 13 or more independent
shops and buy at emerald prices. So "B is 5× dearer than A" is true, and the
exchange rate, not a goods-implied rate, is the right conversion for a
buyer.

### 3. How many items this concerns

| Items with offers of goods for currencies | Count |
|---|---|
| All items | 1,268 |
| In ≥ 2 currencies | 332 (26%); their offers are 1,938 of 3,636 (53%) |
| With ≥ 2 trusted currency markets | 89 (7%) |
| Offers of items with ≥ 2 trusted markets at tight rates | 734 (20%) |

Where an item has two or more trusted markets, the dearer one costs ×4.05
the cheapest at the median (IQR ×1.97–×8.16). The cheapest market is Emerald
for 68 items, Diamond for 15, Bb coin for 4 and Playtime certificate for 2.

### 4. A graph index from all trades (multilateral methods)

Comparing prices across "countries" (here currencies) from incomplete,
overlapping price lists is a solved problem in price statistics:

- **Country-Product-Dummy (CPD)** regression, used by the World Bank's
  International Comparison Program for purchasing power parities: log price
  of product *i* in country *c* = product effect + country effect.
  It uses every overlap at once and copes with products missing in some
  countries ([Rao, CPD method](https://economics.uq.edu.au/files/5343/WP032004.pdf);
  [World Bank, CPD chapter](https://thedocs.worldbank.org/en/doc/900561487094190462-0050022017/original/OGch23.pdf);
  [weighted CPD and the Rao system](https://onlinelibrary.wiley.com/doi/abs/10.1111/j.1475-4991.2005.00169.x)).
- **GEKS** and **spanning-tree chaining**: transitive indexes from bilateral
  comparisons, chaining through the best-matched pairs
  ([Hill et al., Spatial chaining](https://thedocs.worldbank.org/en/doc/637701510177729968-0050022017/original/ICPTFPCC01DocSpatialchainingHilletal2017.pdf)).
- **HodgeRank**: least squares on a graph of pairwise comparisons. It finds
  one potential per node, and what is left over is the inconsistency
  (cycles, arbitrage) ([Jiang, Lim, Yao, Ye 2011](https://arxiv.org/abs/0811.1067)).
  With every trade as an edge `log price = value(result) − value(cost)`, this
  is CPD extended to barter and currency exchange.
- **Over time:** the **Time-Product-Dummy** (TPD) and GEKS over a rolling
  window, spliced, which statistics offices use for scanner-data price
  indexes ([Eurostat, Guide on multilateral methods in the HICP](https://ec.europa.eu/eurostat/documents/3859598/14503841/KS-GQ-21-020-EN-N.pdf);
  [UNECE, Overview of price index methods for scanner data](https://unece.org/fileadmin/DAM/stats/documents/ece/ces/ge.22/2016/Session_1_room_doc_Netherlands_an_overview_of_price_index_methods.pdf)).

The prototype ([price-graph.ts](../../scripts/price-index/price-graph.ts),
unit-tested; run with `npx tsx scripts/price-graph.ts`) fits these as
weighted least squares on log pair medians:

- Each edge is one in-stock pair (1,647 goods-for-currency, 27
  currency-for-currency, 303 other).
- Weight = independent shops, capped at 5. Emerald is fixed at 0.
- Solved with Gauss-Seidel sweeps: the whole graph takes **45 ms** in Node.

**Test: predict a market the model has not seen.** Each of the 187 trusted
goods markets whose item has another trusted market is hidden in one of 5
folds. Its median is predicted from everything else.

| Model | Predicted | Median error | P75 error | Within ×2 | Bias |
|---|---|---|---|---|---|
| X: other markets at the exchange rate (today's "≈") | 134 | ×3.2 | ×8.99 | 29% | ×1 |
| X-min: cheapest other market at the exchange rate | 134 | ×3.13 | ×8.99 | 28% | ×1.11 |
| CPD: goods for currencies | 145 | ×2.62 | ×4.64 | 34% | ×0.93 |
| **Graph: all trades (HodgeRank)** | 153 | **×2.45** | ×4.68 | 36% | ×1.24 |
| Graph, exchange markets ×20 weight | 153 | ×2.64 | ×5.13 | 35% | ×1.31 |
| CPD with a slope per currency | 145 | ×2.52 | ×4.83 | 40% | ×0.99 |

The graph models roughly halve the tail (P75 ×4.7 against ×9) and predict
more markets. Forcing the currency levels towards the exchange rates
(×20 weight) makes them worse: the goods economy does not follow the
exchange rate. The slope model gains little and becomes unstable for
currencies with few goods (Netherite: ×41).

**Test: a thin market.** For markets with ≥ 3 shops, each offer alone is
compared with the median of the market's other offers ("one offer"), as is
the model's prediction for the hidden market:

| Model | Offers | One offer: median error | Model | Blend (geometric mean) | Within ×2: one offer / model / blend |
|---|---|---|---|---|---|
| CPD | 467 | ×1.89 | ×2.87 | ×2.03 | 57% / 30% / 48% |
| Graph | 493 | ×1.93 | ×2.53 | ×2.06 | 56% / 34% / 47% |
| X (exchange rate) | 409 | ×2 | ×2.91 | ×2.2 | 52% / 34% / 46% |

A single shop in the same currency predicts its market better than any
cross-currency model, and blending does not help. **Markets are segmented
per item:** how dear an item is in diamonds against emeralds varies by item
(×2.5 typical) more than shops vary within one market (×1.9). So the graph
index is the best *estimate* where an offer has no trusted market of its
own, but it cannot replace a trusted same-currency median.

**Currency price levels** (emeralds of goods per unit) against the exchange
rate:

| Currency | Goods markets | Exchange rate | CPD level | Graph level |
|---|---|---|---|---|
| Diamond | 929 | 157 | 33.8 | 36.6 |
| Bb coin | 76 | 19.6 | 8.61 | 8.24 |
| Netherite ingot | 34 | 15,978 | 767 | 1,804 |
| Playtime certificate | 47 | 25,264 | 3,571 | 4,994 |
| Gold ingot | 10 | 1.49 | 0.3 | 0.31 |
| Iron ingot | 11 | 1.39 | 0.37 | 0.4 |
| Inactivity ticket | 3 | 288 | 72 | 86.8 |

Every currency buys 2–20× fewer goods than its exchange rate says, so this
is not a Diamond oddity: measured at exchange rates, goods are cheapest in
emeralds. The levels give currencies with poor exchange markets (Gold ×4.5
spread, Playtime certificate ×3.8) a usable goods-based value.

**Coverage.** 412 of today's 428 estimates, and 68 offers that have no
judgement today, get a reference from other markets. 889 offers stay
without one: their item has only its own single market, and a model
"reference" would just repeat the offer.

**Golden carrot and totem.**
- Golden carrot: the graph values it at 1.02 em. Emerald shops (0.49 em)
  are cheap for it, and diamond shops (0.0625 Diamond, against 0.03
  predicted at Diamond's goods level) are dear.
- Totem of undying: 15.5 em. Emerald shops (1 Emerald block = 9 em) are
  cheap, and diamond shops (1 Diamond, against 0.46 predicted) are dear.

The graph index answers "is this a normal price for this currency"; the
exchange rate answers "where is it cheaper for me".

**History.** The price history (ADR-029) records hourly pair medians, so a
rolling-window TPD can be fitted over time as well. Each pair then counts
with its last days of observations, which smooths thin and intermittent
markets, and the currency levels become time series. It was **not
evaluated**: there is no local copy of the history, and this investigation
does not call the live API. Two limits:
- The history only keeps pairs with ≥ 2 shops, while 1,115 of the 1,647 goods
  markets have one shop.
- The fit (45 ms) belongs in the hourly snapshot job (Node in GitHub
  Actions), not in a Worker.

### 5. The graph as the main strategy: a mixed model

Finding 4 compared the graph *instead of* a market's own median, and the
graph lost. The standard way to combine them is a **mixed model**: CPD with a
random effect per market (in the ICP literature, CPD with an item×country
interaction). It is the same least squares as before, with two changes
([price-graph.ts](../../scripts/price-index/price-graph.ts)
`fitMarketReferences`, unit-tested; `npx tsx scripts/price-graph-main.ts`):

- **Item and currency values** are fitted with weight shops / (1 + shops /
  k): the inverse variance of a market's median, so no single market can
  outweigh the rest. This replaces the ad-hoc cap of 5.
- **Each market's reference** is its own median shrunk towards the graph:
  weight shops / (shops + k) on its own median, the rest on the graph's
  prediction. This is the best linear unbiased predictor of the market
  effect.

**k from the data.** k = σ² / τ², where:
- σ is how far one shop's price lies from the median of the other offers in
  its market: 0.6 in log, ×1.82 typical, from 1,745 offers.
- τ is how far a hidden market lies from the graph's prediction, less its
  own sampling noise (153 markets, iterated).

That gives **k ≈ 0.2 shops**. A market's own median weighs 83% with 1 shop,
91% with 2, 96% with 5.

**Check on a simulated one-shop market:** each offer of a market with ≥ 3
shops is the market's only data (the graph prediction hides the market),
and the truth is the median of the other offers.

| k (shops) | Weight of the one offer | Median error | P75 error | Within ×2 |
|---|---|---|---|---|
| 0 (own offer only) | 100% | ×1.93 | ×4 | 56% |
| **0.2 (estimated)** | 83% | **×1.79** | ×3.35 | 54% |
| 0.5 | 67% | ×1.82 | ×3.22 | 58% |
| 1 | 50% | ×2 | ×3.13 | 51% |
| 4 | 20% | ×2.15 | ×3.58 | 45% |
| ∞ (graph only) | 0% | ×2.35 | ×4.13 | 38% |

The mix beats both its parts, and the estimated k sits at the minimum, which
confirms the variance estimate. The gain is modest: the mixed graph moves a
one-shop market's reference by ×1.09 at the median (P90 ×1.27).

**Strategies compared** (3,636 offers of goods for graph currencies; Deals:
confident, own market ≥ 2 shops, ≤ −75%; Best per item over the 332 items
sold in ≥ 2 currencies):

| Strategy | Judged (≈) | Flips vs today | Deals | Best per item picks a dearer offer | Top 100 shared with today | Golden carrot A / B | Totem 27 for 4 Diamond |
|---|---|---|---|---|---|---|---|
| Today: same-currency median, else ≈ at exchange rates | 2,679 (428) | — | 142 | 54 (16%) | 100 | +14% / −75% | −85% |
| C′: cheapest trusted market at tight rates (raw medians) | 2,679 (428) | 87 | 120 | 11 (3%) | 87 | +14% / +398% | +158% |
| G1: graph only, in the offer's currency | 2,731 (480) | 211 | 182 | 123 (37%) | 58 | −45% / −48% | −64% |
| G2: one emerald index per item, offers at exchange rates | 2,731 (480) | 396 | 119 | 0 (0%) | 52 | −45% / +141% | +66% |
| G3a: mixed graph, in the offer's currency | 2,731 (480) | 15 | 136 | 127 (38%) | 96 | +12% / −74% | −85% |
| G3: mixed graph + cheapest market at tight rates | 2,731 (480) | 97 | 121 | 17 (5%) | 87 | +12% / +389% | +156% |
| **G4: G3, another currency only when ≥ ×1.5 cheaper** | 2,731 (694) | 153 | 102 | 46 (14%) | 70 | **+12% / +389%** | **+156%** |

Median Deal % of confident offers. Within its own market a typical offer
should be near 0%; for an item sold in one currency only, there is nothing
cheaper, so a cash judgement should be near 0% too.

| Offers | Today | C′ | G1 | G2 | G3a | G3 | G4 |
|---|---|---|---|---|---|---|---|
| Diamond offers, items sold only for Diamond (418) | 0% | 0% | 0% | **+362%** | 0% | 0% | 0% |
| Emerald offers, items sold only for Emerald (336) | 0% | 0% | 0% | 0% | 0% | 0% | 0% |
| Diamond offers, items also sold for Emerald (351) | 0% | +384% | +2% | +371% | 0% | +380% | +384% |

What this shows:
- **G1 (graph only)** judges against "what this currency usually charges".
  It calls both golden carrot offers cheap, and Best per item gets worse
  than today (123 misses).
- **G2 (one emerald index, exchange rates)** is the "single price per item"
  idea. It cannot work, because the index is in goods emeralds while
  diamonds are worth 4× more at exchange shops. Every diamond-only item
  shows +362% though there is nowhere cheaper to buy it.
- **G3a** is today's column computed by the graph: 15 flips, all estimates.
- **G3** keeps today's behaviour where the data is rich, uses the graph
  where it is thin, and compares currencies in cash. Its 17 Best per item
  misses are offers in currencies without a tight rate (Gold, Netherite,
  Playtime certificate), which are not re-based by design.
- **G4** (the decision) adds the ×1.5 rule. Another currency becomes the
  yardstick only when it is clearly cheaper, and a thin market (one shop,
  through the mixed graph) can be the yardstick too, but then the judgement
  is an estimate "≈". That is why it has more estimates (694) and fewer
  deals (102).
  - Best per item misses 46 items, but mostly by little: median ×1.33,
    70% within ×1.5, P90 ×1.9. Those are the items where the currencies are
    about equal, which the rule deliberately leaves alone. Today's misses
    reach ×17 (P90) and ×105.
  - It works in both directions: 577 diamond offers (206 items) are judged
    against cheaper emerald or Bb coin shops, 80 emerald offers (26 items)
    against cheaper diamond or Bb coin shops, and 35 Bb coin offers (24
    items) against a cheaper currency.

**Both directions, from the data:**

| Golden carrot (cheaper in emeralds) | em each | Today | G4 |
|---|---|---|---|
| 64 for 2 Emerald block | 0.28 | −43% | −44% |
| 16 for 1 Emerald block | 0.56 | +14% | +12% |
| 64 for 1 Diamond | 2.45 | −75% | **+389%** |
| 1728 for 4 Diamond block | 3.27 | −67% | **+553%** |
| 16 for 1 Diamond | 9.81 | 0% | **+999%** |

| Paper (cheaper in diamonds) | em each | Today | G4 |
|---|---|---|---|
| 64 for 3 Emerald block | 0.42 | −83% | −52% |
| 1728 for 5 Diamond | 0.45 | −44% | −49% |
| 1728 for 1 Diamond block | 0.82 | 0% | −8% |
| 64 for 1 Diamond | 2.45 | +200% | +177% |
| 32 for 16 Emerald block | 4.5 | +83% | **+408%** |

**How much swapping a diamond for 144 emeralds first gains**, for the 83
items with enough shops in both currencies (the per-item gap, at the real
selling price):

| Swapping first gets you… | Items | Examples |
|---|---|---|
| less: diamonds are the better money | 14 | green dye, paper, glass, bone meal |
| about the same (< ×1.5) | 6 | |
| ×1.5 to ×3 more | 15 | |
| ×3 to ×10 more | 28 | golden carrot, totem of undying |
| more than ×10 | 20 | leaves, mangrove roots, raw copper block |

So general advice ("swap your diamonds") would be wrong for some items; the
per-item Deal % gets every one of them right.

## Options considered

Each option compares an offer's emerald-equivalent price with a per-item
reference, over the 3,636 offers. "Flip": one judgement says good and the
other bad (±10% neutral band). "Gap": the factor between the two ratios.
"Robustness": how far the reference moves when the item's cheapest offer is
removed (items in ≥ 2 currencies).

| Option | Reference | Offers judged | Flips | Gap ≥ ×2 | Deals ≤ −75% | Robustness: moves ≥ ×1.5 (P90) | Golden carrot A / B |
|---|---|---|---|---|---|---|---|
| Today | same currency, else ≈ `getValue()` | 3,287 trades | — | — | 142 (confident) | — | +14% / −75% |
| A | pooled median of all offers | 2,643 | 80 (3%) | 366 (14%) | 264 | 26% (×1.98) | −77% / 0% |
| B | pooled 25th percentile | 2,643 | 152 (6%) | 656 (25%) | 94 | 43% (×3.29) | +14% / +398% |
| C | cheapest trusted currency market | 2,484 | 89 (4%) | 336 (14%) | 175 | 26% (×3.35) | +14% / +398% |
| D | median of the market medians | 2,484 | 93 (4%) | 295 (12%) | 300 | 18% (×1.62) | −89% / −52% |
| E | existing `getValue()` (buy+sell, transitive) | 2,679 | 105 (4%) | 386 (14%) | 277 | — | −77% / 0% |
| **C′** | **C, tight-rate currencies only** | **2,382** | **87 (4%)** | **328 (14%)** | **168** | as C | **+14% / +398%** |

(The Deals column of the options counts estimates too; the proposed Deals
filter below counts only offers whose own market is trusted.)

- **A (pooled median) and E (`getValue()`)** land wherever most offers are.
  For golden carrot that is exactly offer B (0%), which makes every emerald
  offer look like a steal (A at −77%). With two segmented markets the
  pooled distribution has two peaks, and its median describes neither.
- **B (low quantile)** is the least robust option and the quantile is
  arbitrary.
- **D (median of markets)** is the most robust, but with two markets it is
  their mean (5.15 em for golden carrot), a price no shop charges.
- **C (cheapest trusted market)** means "what you typically pay where it is
  cheapest". It is today's same-currency judgement whenever the offer is in
  that market or the item has one currency, and otherwise exactly that
  judgement times the market premium. C′ drops currencies whose rate cannot
  carry a comparison.
- Not a cash comparison:
  - **Goods-implied rates as the conversion** (the graph's currency levels,
    ≈ 37 em/diamond) would hide the premium the user needs to see when
    choosing where to buy. They are used instead for what they are good at:
    the estimate for thin markets (Decision 2).
  - **A marker alone**, keeping today's %, does not fix sort or Best per
    item, and the cell would show −75% while sorting as +398%.
  - **An em/unit price column** costs width, and users would still have to
    work out the deal themselves.

## Decision: G4

**How the Deal % works, in four steps** (golden carrot):

1. **The typical price per currency** for the item: emerald shops 0.49 em
   per carrot (8 shops), diamond shops 1/16 diamond (6 shops).
2. **Everything in emeralds at the exchange rate** (1 Diamond ≈ 157 em):
   diamond shops ask 9.8 em per carrot.
3. **The yardstick:** the cheapest currency, if it is at least ×1.5 cheaper
   than the offer's own currency; otherwise the offer's own currency. Here
   emerald shops are ×20 cheaper, so every carrot offer is compared with
   about 0.5 em.
4. **The offer against the yardstick:** "64 for 1 Diamond" costs 2.45 em per
   carrot, about 5× the yardstick: **+389%**. "16 for 1 Emerald block" costs
   0.56 em: **+12%**. "64 for 2 Emerald blocks" costs 0.28 em: **−44%**, the
   best buy.

**The rules:**

1. **One model.** `buildValuation()` (in the shop data worker) fits the mixed
   price graph over all in-stock pairs (finding 5), with Emerald at 0 and k
   estimated from the same data (σ² from offers around their market, τ² from
   markets around the graph, clamped to a sane range, for example 0.1–2
   shops). The result:
   - a **reference price** per market (step 1);
   - a **price index** per item and a **goods price level** per currency,
     available for later use.
2. **Reference of an offer in its own currency:** its market's reference
   (its own median shrunk towards the graph). This is today's median for
   markets with several shops, the graph's estimate for thin ones.
   - **Confident** when the own market has ≥ `minIndependentShopsPerItem`
     independent shops (≥ `minIndependentShops` for core items, as
     `getTrustedPairPrice`); otherwise an estimate "≈", never a deal or an
     alert.
   - **No judgement ("—")** when the item has no market but the offer's own
     one and that has fewer shops: the graph knows nothing else about it.
3. **The yardstick across currencies.** The item's cheapest market in a
   "tight" currency, converted at the currency graph's mid rate. A tight
   currency has both an emerald buy and sell rate with buy/sell ≤ ×1.5;
   today that is Emerald, Diamond and Bb coin.
   - It replaces the offer's own market **only when it is at least ×1.5
     cheaper** (`MIN_SWITCH_GAP`). That covers the exchange margin (144 em
     selling a diamond, 171 buying one) and the walk. Then the deal ratio is
     the offer's emerald-equivalent price ÷ the yardstick.
   - It works **in both directions**: dear emerald offers for paper are
     judged against the cheaper diamond shops.
   - A **thin market** (one shop, through the mixed graph) can be the
     yardstick. Then the judgement is an estimate "≈".
   - **Item in one currency, currencies within ×1.5, or the offer is in the
     cheapest market:** the same as the same-currency judgement.
   - **Offers in non-tight currencies, two-item costs, barter, shops buying
     goods, currency exchange:** judged in their own currency only.
4. **One number.** The cell shows the Deal %. When another currency is the
   yardstick, the tooltip says so in one sentence (see UX).
5. **Consumers** read the new percent: sort by Deal, Best per item, and the
   Deals filter (still confident only).

C′, the cheapest-market comparison on raw medians, is the first prototype of
this. The evidence below was computed for C′, without the ×1.5 rule. For
G4's totals see finding 5: Deals 102, Best per item misses mostly within
×1.5, golden carrot and totem as in C′.

### Evidence: C′ against today

| What changes | Offers |
|---|---|
| Judged by C′ (and judged now) | 2,382 |
| In their item's cheapest market, so the Deal % is unchanged | 1,803 (prototype differs from the app: 0) |
| Changed by > 1% | 513 |
| ↳ own market trusted, dearer than the cheapest market | 372 |
| ↳ own market thin (stays an estimate ≈) | 141 |
| Own market trusted and judged cheaper than now | 0 |

| Verdict now → proposed (±10% band; ≈ = estimate) | Offers |
|---|---|
| fair → bad | 137 |
| good → bad | 81 |
| good → fair | 4 |
| ≈ estimates changing verdict | 30 |

| Interaction | Now | Proposed |
|---|---|---|
| Deals filter (≤ −75%, confident only) | 142 | 120 (0 added, 22 dropped) |
| Best per item (items in ≥ 2 currencies): the pick is dearer than the item's cheapest offer | 54 items (16%), P90 ×17.4 | 11 items (3%), P90 ×1.94 |
| Sort by Deal: of today's 100 best confident offers | 100 | 87 stay in the top 100 |

The 22 dropped deals are all offers in a market about ×1.4 or more dearer
than the item's cheapest. Examples:

| Offer | Now | Proposed |
|---|---|---|
| 64 Golden carrot for 1 Diamond | −75% | +398% |
| 27 Totem of undying for 4 Diamond | −85% | +158% |
| 16 Raw copper block for 1 Diamond | −85% | +675% |
| 1728 Stick for 1 Diamond | −80% | +191% |
| 8 Dried kelp block for 1 Emerald block (Diamond is cheaper here) | −87% | −72% |

The remaining 11 Best-per-item misses involve a non-tight currency or an
item without a trusted market.

### Largest disagreements, checked by hand

One offer per item, sorted by the gap between today's ratio and C′. Markets
are in emerald-equivalents per unit, with independent shops in brackets;
\* means untrusted.

| # | Offer | em/unit | Now | C′ | Markets | Check |
|---|---|---|---|---|---|---|
| 1 | 1 Armadillo scute for 2 Emerald | 2 | ≈+14% | ≈−99% | Emerald 1.5* (1); Diamond 314 (2) | Own market is one shop. The only trusted market is two shops asking 1–3 Diamonds a scute. True in absolute terms, but measured against an outlier market. It stays an estimate, so it is never a deal (risk 2). |
| 2 | 32 Cherry leaves for 1 Diamond | 4.9 | −50% | +999% | Emerald 0.078 (2); Diamond 9.81 (2) | Emerald shops sell 64 for 5 em. A diamond sold for 144 em buys about 1,800 leaves there, not 32. Index right. |
| 3 | 32 Mangrove leaves for 1 Diamond | 4.9 | 0% | +999% | Emerald 0.078 (2); Diamond 4.9 (3) | Same pattern; "32 for 1 Diamond" is the granularity floor. Index right. |
| 4 | 16 Nether wart block for 2 Diamond | 19.6 | +300% | +999% | Emerald 0.078 (2); Diamond 4.9 (2) | Already bad; now ×250 the emerald price. Index right. |
| 5 | 16 Mangrove roots for 2 Diamond | 19.6 | +300% | +999% | Emerald 0.078 (2); Diamond 4.9 (3) | As #4. |
| 6 | 1728 Raw copper block for 30 Diamond block | 24.5 | −63% | +999% | Emerald 1.27 (2); Diamond 66.2 (5) | Emerald shops sell 64 for 8 Emerald blocks (1.13 em each); this is cheap only among diamond sellers. Index right. |
| 7 | 32 Oak leaves for 1 Diamond | 4.9 | ≈0% | ≈+999% | Emerald 0.11 (2); Diamond 4.9* (1) | Own market thin; estimate. Plausible. |
| 8 | 1728 Bamboo for 9 Diamond | 0.82 | ≈−70% | ≈+999% | Emerald 0.063 (9); Diamond 0.82* (1) | Nine emerald shops at 0.063 em. Today's estimate (pooled `getValue()`) called it a bargain. Index right. |
| 9 | 1728 Quartz block for 3 Diamond block | 2.45 | −57% | +999% | Emerald 0.2 (2); Diamond 5.72 (5) | Quartz block is not reversible, so it is priced per block. 64 for 1 Emerald block against 64 for 1 Diamond. Index right. |
| 10 | 1 Red dye for 1 Emerald | 1 | ≈−66% | ≈−99% | Emerald 0.78* (1); Diamond 80.9 (2) | Like #1: the only trusted market is an outlier. Estimate only. |

Golden carrot, all offers:

| Offer | em/unit | Now | C′ | In its market × market premium |
|---|---|---|---|---|
| 64 for 2 Emerald block (3 offers) | 0.28 | −43% | −43% | ×0.57 × ×1 |
| 16 for 1 Emerald block (A) | 0.56 | +14% | +14% | ×1.14 × ×1 |
| 64 for 1 Diamond (B, 3 offers) | 2.45 | −75% | +398% | ×0.25 × ×19.9 |
| 1728 for 4 Diamond block | 3.27 | −67% | +564% | ×0.33 × ×19.9 |
| 16 for 1 Diamond (2 offers) | 9.81 | 0% | +999% | ×1 × ×19.9 |
| 1 for 1 Diamond | 157 | +999% | +999% | ×16 × ×19.9 |

The strongest-backed case is not in the top 10 because its gap is smaller:
Totem of undying. Emerald shops (8) sell it for 1 Emerald block, and diamond
shops (9) for 1 Diamond, a ×17.4 premium. "27 for 4 Diamond" moves from −85%
to +158%.

## Interactions

| Feature | Effect | `HISTORY_MODEL_VERSION` bump / Worker change |
|---|---|---|
| Deal column | Offers in a clearly dearer currency change (finding 5); the tooltip explains | No / No |
| Deals filter (≤ −75%, ADR-019, ADR-023) | Confident only, as now; 142 → 102 (offers against a thin yardstick become "≈") | No / No |
| Best per item (`pickBestPerItem`) | Unchanged code; the percent it reads is comparable across currencies wherever they differ by ×1.5 or more, so it picks the cheapest offer or one within the swap margin | No / No |
| Sort by Deal | Unchanged code; estimates still sort after confident judgements | No / No |
| Watchlist drop alerts (ADR-030, ADR-035) | Unaffected: per (item, currency) cheapest price, no deviation. Do not move them onto the index: a move of the Diamond rate would alert without any price changing | No / No |
| Price history (ADR-029 §2–4) | Stages 1–3: unaffected; pair series stay as they are. Stage 4 adds index series in a **new table** (below). Existing rows do not change meaning, so no bump; bump only if what a pair median is changes | Stages 1–3: No / No. Stage 4: No bump; D1 migration + new read-only endpoint |
| Cheapest-price trends (ADR-029 §5b) | Unaffected: per pair; arrows stay on the offers at the pair's cheapest price. A "cheapest anywhere" trend would mix in rate moves; not proposed | No / No |
| Exchange-rates dialog, flips (ADR-019) | Unaffected; the index only reads the graph's quotes | No / No |
| Shop data worker (ADR-032) | Fits the mixed graph (≈ 80 ms) and computes the reference next to the deviations it already posts; `DeviationResult` gains fields; no new `PipelineSettings` | No / No (browser worker, not Cloudflare) |
| Snapshot job (`scripts/history-snapshot.ts`) | Stage 4: fits the graph over a rolling window of snapshots (TPD) and writes changed item values and currency levels | No bump / migration |

## Constraints

- **Workers Free plan.** No Cloudflare Worker parses shop data or fits the
  graph. The shop data worker fits it from the pair prices it already builds
  (1,977 markets, ≈ 80 ms in Node including the estimate of k, Gauss-Seidel
  without a matrix library; the worker already has its own time limit,
  `SHOP_WORKER.PROCESS_TIMEOUT_MS`).
  The history version (stage 4) runs in the snapshot job on GitHub Actions;
  the Worker only reads stored values. Writes stay change-only (> 0.5%), as
  for `price_point`, to protect the D1 write quota.
- **Bundle.** It needs a small pure module in `src/valuation/` (estimate
  < 1 kB brotli for the graph fit and the yardstick) that
  runs in the worker chunk. The page needs only the extra fields of
  `DeviationResult` and the tooltip text. Check in stage 1 whether
  `restoreValuation()` also needs the index on the page; it does if the page
  computes deviations for trades the worker did not post. If so, post the
  fitted values with the price tables rather than fitting twice.
- **Validation and conventions.** No new external data. The two thresholds
  (tight rate: buy/sell ≤ ×1.5; another currency as yardstick: ≥ ×1.5
  cheaper) are constants in `src/constants/thresholds.ts`, or optional `analysis.*` values
  in `AppConfigSchema` (Valibot since ADR-039, read with `safeParse`). `undefined`, not
  `null`; JSDoc; unit and property tests next to the module.

## UX

One number and one sentence; nothing else is added to the table.

- **Cell:** the Deal %, in the verdict colour, as today. Estimates keep "≈"
  and italics.
- **Tooltip.** When the offer's own currency is the yardstick, it is as
  today: "Compared with other shops selling Golden carrot for Emerald."
  When another currency is the yardstick, one plain sentence says which
  currency is cheaper for this item, and the offer's price in the same
  terms:
  > Golden carrots are much cheaper in emerald shops: about 0.5 em each. This offer: 2.45 em each.

  > Paper is cheaper in diamond shops: about 0.8 em each. This offer: 4.5 em each.
- **No** second line, marker, panel, banner or colour per market.

## Exposing the two markets

### What it is

The server has two kinds of market that disagree:
- **The money market:** exchange shops swap diamonds and emeralds at about
  144 (sell) to 171 (buy) emeralds per diamond. It has 13 or more
  independent shops and a tight spread. 17 independent shops pay emeralds
  for diamonds and hold about 270,000 emeralds, roughly 1,900 diamonds'
  worth.
- **The goods markets:** shops selling goods for each currency. At the
  exchange rate, goods priced in diamonds cost about ×4.3 what they cost in
  emeralds (81 items in both), and in Bb coin about ×2.2. The gap varies per
  item: golden carrot ×20, totem ×17, some items about ×1.

Economists call this a violation of the **law of one price**: the same good
costs differently depending on the currency. When it holds for a whole
basket of goods, a currency's **purchasing power** differs from its
**exchange rate**, and the rate implied by goods is its **purchasing power
parity (PPP)**. The Economist's **Big Mac index** shows this gap for real
currencies by comparing one standard product everywhere
([Investopedia](https://www.investopedia.com/articles/fundamental-analysis/ppp-big-mac.asp);
[Big Mac index, a multilateral view](https://centaur.reading.ac.uk/121231/1/1-s2.0-S1062940825000385-main.pdf)).

### Why such a gap can last

Arbitrage should close it: sell the diamond for 144 emeralds and buy at
emerald prices. Price gaps persist when arbitrage is costly. The deviations
are bounded by transaction costs, and segmented markets keep them open
([limits to arbitrage](https://mycroftproject.substack.com/p/the-price-must-be-the-same);
[law of one price](https://umbrex.com/resources/economics-concepts/microeconomic-theory/law-of-one-price/)).
Player economies show the same, for example price gaps between EVE Online's
regions ([discussion of EVE's economic reports](https://news.ycombinator.com/item?id=13142890);
[Virtual economic theory](https://www.gamedeveloper.com/business/virtual-economic-theory-how-mmos-really-work)).

Here the costs are travel to an exchange shop, time, habit (a player holding
diamonds pays in diamonds), and **not knowing**: search frictions are a
known cause of price dispersion
([Menzio, price dispersion and stickiness](https://wp.nyu.edu/guido_menzio/price-dispersion-and-price-stickiness/)).
Sellers also rarely reprice (menu costs), and prices in diamonds are coarse
(1 Diamond, 1 Diamond block). Exchange shop stock is not the limit (above).
The app cuts the cost of not knowing, so showing the gap is what helps
players most. Over time it may also narrow the gap, which the history will
show.

### How to show it

The goal: visitors become aware of the gap without numbers or statistics
to learn. Three layers, each quieter than the last:

1. **At a glance: the Deal % itself.** No new UI. Diamond offers for golden
   carrots turn from a green −75% to an orange +389%; the cheap emerald
   offers rise to the top of the sort; Best per item picks them. The
   visitor sees which currency wins without reading anything.
2. **When they wonder why: one sentence** in the tooltip, about the item,
   in either direction: "Golden carrots are much cheaper in emerald shops"
   or "Paper is cheaper in diamond shops". Advice, not statistics. It never
   says "swap your diamonds" in general, because for 14 of the 83 items sold
   in both currencies diamonds are the better money (finding 5).
3. **For the curious: the numbers** stay behind a click in the
   exchange-rates dialog, as today, and can grow there later.

Wording stays neutral: "cheaper in emerald shops", never "overpriced". The
gap is a fact about the market, not about one seller.

**Possibly later, only if players ask for it:**
- A "buys goods worth ≈ 35 em" column per currency in the exchange-rates
  dialog, and a chart of the gap over time (stage 4).
- A "show exchange shops" link in the tooltip sentence.
- A short "what's new" note, and a post on the server's Discord, when the
  change goes live: "The Deal % now compares across currencies."

**Considered and left out:** a line under the search fields, panels with
bars, a "convert first" card with item counts, a second line in the Deal
cell, and a colour or icon per market. Each repeats what the Deal % already
says, and together they made the screen noisy (two mockups). Colour per
market would also clash with the palette rules: orange already means a bad
deal, and blue is reserved for map overlays (AGENTS.md).

### Not measured yet

- **Real round trips.** 208 offers *buy* goods for a currency. Where a shop
  pays diamonds for a good that emerald shops sell cheaply, a player gains
  by buying, selling and exchanging. This extends the Flips (ADR-019) and
  needs its own check against stock.
- **Whether diamond-priced goods sell at all.** The feed has no sales; stock
  that never moves would mean the gap exists on paper only.

## Risks

1. **Yardstick jumps.** When an item's cheapest market changes (a shop sells
   out or a new one opens), the yardstick moves with it. The ×1.5 rule and
   the mixed graph (which steadies one-shop markets) damp this; open
   question 2 would damp it more.
2. **An outlier market as the only yardstick** (armadillo scute, red dye):
   a thin yardstick makes the judgement an estimate, so it never counts as a
   deal or an alert.
3. **Diamond-only players see more orange.** That is the point, but
   converting costs a trip. The tooltip sentence says why ("Golden carrots
   are much cheaper in emerald shops"), and within ×1.5 nothing changes.
4. **Rate drift.** The premium moves with the Diamond rate. Diamond's spread
   (±9%) is small against premiums of ×2–×60; Bb coin depends on a 5-shop
   Diamond–Bb market.
5. **Lot size.** Someone buying a few items cannot pay a fraction of a
   diamond. Per-unit judgement and bulk discounts are kept as in ADR-019.
6. **One snapshot.** All numbers come from one fetch. Re-run both scripts on
   fresh data before stage 1.
7. **The graph is a weak predictor on its own** (×2.35 for a hidden market),
   because markets are segmented per item. The mixed model therefore gives it
   little weight where a market has data (17% for one shop). Estimates keep
   the "≈" and never trigger deals or alerts.
8. **k drifts with the data.** It is re-estimated on every refresh from the
   same data; clamp it so one odd refresh cannot hand references to the
   graph. Least squares is sensitive to a few absurd markets; the
   inverse-variance weights bound each market's influence, and a robust
   reweighting (Huber/IRLS) can be added in stage 1 if needed.

## What the data cannot show

- Whether offers sell. There are no timestamps or volumes, and stock is not
  demand.
- Whether the 144-emerald sell rate holds for many diamonds. Exchange shops
  hold about 270,000 emeralds now, but the feed does not show how fast that
  refills.
- Travel and conversion costs, and players who cannot reach emerald shops.
- Whether the owner and 16-block clustering (ADR-001) really separates
  independent sellers; the index inherits its trust rule.
- Why diamond shops price as they do. A small-unit effect is not supported:
  bucketing by either side's price gives opposite trends (finding 2).
- Whether the history-based index (TPD over a rolling window) is better than
  a single snapshot: no history was available locally.

## Open questions

1. Thresholds: a tight rate at buy/sell ≤ ×1.5, another currency as
   yardstick at ≥ ×1.5 cheaper. Config or constants? Should Netherite
   (×2.4, composed) count as tight?
2. Should a market need 3 shops (instead of 2) before it becomes the
   yardstick for other currencies, to damp jumps (risk 1)?
3. Shops buying goods (208 trades): mirror the rule with the best-paying
   market?
4. Wording of the tooltip sentence: "much cheaper" from which gap, and
   should it mention the exchange rate ("1 Diamond ≈ 157 em")?
5. Two-item costs (251) and barter (210): leave as is? The graph already
   uses barter edges.
6. History window and weighting for the TPD: 7 days of hourly snapshots,
   older snapshots down-weighted? Splice method (Eurostat's guide compares
   several)? Should 1-shop pairs be recorded for it, which costs D1 writes?
7. ~~Re-estimate k on every refresh, or fix it in config?~~ Decided: fixed
   (`PRICE_GRAPH.SHRINKAGE_SHOPS`), see Implementation. With history, k can
   be estimated over time (TPD).

## Implementation plan

Stages 1–3 are done (see Implementation at the top); stages 4–6 are open.

0. **This ADR:** prototypes and scripts; re-run all three on a fresh
   `npm run fetch-data`.
1. **Pure modules** in `src/valuation/`:
   - `price-graph.ts`: `fitMarketReferences(markets, { anchor, shrinkage })`
     and the estimate of k → item values, currency levels and a reference per
     market (finding 5).
   - `price-index.ts`: the yardstick per item: the cheapest market in a
     tight currency, used when it is ≥ ×1.5 cheaper (decision 3).
   - Unit tests, plus property tests: with k → 0 every reference is its own
     median (today's judgement); an item in one currency, or currencies
     within ×1.5, keep today's judgement; the graph recovers consistent
     prices exactly.
   - Exposed on `Valuation`; built in the worker and posted with the price
     tables, so the page does not fit again.
2. **Deviation:** `createDeviationCalculator` uses the reference of
   decision 2 and the yardstick of decision 3.
   - `DeviationResult` gains the yardstick `{ currency, value, shops }`
     when it is another currency; `basis` stays `same-currency` (confident)
     or `cross-currency` (estimate).
   - Deals, sort and Best per item follow without code changes.
   - Update `deviation.test.ts`, and add a Gherkin scenario with mocked
     golden carrot data (and one in the other direction, like paper).
3. **UX:** the tooltip sentence (`getDealDisplay`), in the same release as
   stage 2. E2E covers the new text. Nothing else is added to the table.
4. **History (TPD), later:**
   - The snapshot job fits the graph over a rolling window of snapshots and
     writes changed item values and currency levels to a new D1 table, for
     example `index_point(node_id, ts, value, markets)` (migration 0004,
     change-only).
   - The history Worker serves it read-only, for example
     `GET /index?item=` and currency levels for the rates dialog, cached
     like `/history`.
   - No `HISTORY_MODEL_VERSION` bump: pair series do not change.
5. **Possibly later, if players ask:** the goods rate and the gap over time
   in the exchange-rates dialog; a "show exchange shops" link; a sell-side
   mirror; round-trip flips through shops that buy goods (measure first).
6. **Docs** with stage 2: glossary (price index, yardstick currency), the
   ADR-018 and ADR-019 amendments, `docs/architecture.md`, and the ADR list
   in `AGENTS.md`; ADR-029 with stage 4.

## Appendix: script output

All on `public/data.json` of 2026-11-28.

### A. `npx tsx scripts/price-index.ts`

#### Data

7006 trades, 4990 in stock; minIndependentShopsPerItem 2.

| In-stock trade kind | Trades |
|---|---|
| Good for a graph currency (index applies) | 3636 |
| Currency for currency (rates, flips) | 176 |
| Shop buys a good for a currency | 208 |
| Barter (cost is not a graph currency) | 210 |
| Two-item cost | 251 |
| Unpriceable or mixed shulker | 509 |

Current Deal column: 3287 in-stock trades judged, 2450 same-currency, 837 estimates (≈).

#### Currency graph

| Currency | Buy (em) | Sell (em) | Mid (em) | Buy / Sell | Via | Tight (≤ ×1.5) |
|---|---|---|---|---|---|---|
| Emerald | 1 | 1 | 1 | ×1 |  | yes |
| Netherite ingot | 24,624 | 10,368 | 15,978 | ×2.38 | Diamond | no |
| Diamond | 171 | 144 | 157 | ×1.19 |  | yes |
| Gold ingot | 3.17 | 0.7 | 1.49 | ×4.54 | Diamond | no |
| Iron ingot | 1.39 | — | 1.39 | — | Diamond | no |
| Bb coin [loyalty 10] | 21.4 | 18 | 19.6 | ×1.19 | Diamond | yes |
| Inactivity ticket [efficiency 1] | — | 288 | 288 | — | Diamond | no |
| Playtime certificate [efficiency 1] | 49,248 | 12,960 | 25,264 | ×3.8 | Diamond | no |

##### Direct markets between currencies (all in-stock offers, trusted or not)

| A in B | Buy | Sell | Buy / Sell | Shops (weaker side) |
|---|---|---|---|---|
| Emerald in Netherite ingot | 0.000064 | — | — | 1 |
| Emerald in Diamond | 0.0069 | 0.0059 | ×1.18 | 13 |
| Emerald in Gold ingot | 4 | 32 | ×0.13 | 1 |
| Emerald in Iron ingot | 3 | 1 | ×3 | 1 |
| Emerald in Bb coin [loyalty 10] | 0.056 | — | — | 1 |
| Emerald in Inactivity ticket [efficiency 1] | 0.0058 | — | — | 1 |
| Netherite ingot in Diamond | 144 | 72 | ×2 | 6 |
| Netherite ingot in Playtime certificate [efficiency 1] | 1 | 0.33 | ×3 | 3 |
| Diamond in Gold ingot | 207 | 54 | ×3.83 | 4 |
| Diamond in Iron ingot | — | 126 | — | 6 |
| Diamond in Bb coin [loyalty 10] | 8 | 8 | ×1 | 5 |
| Diamond in Inactivity ticket [efficiency 1] | 0.5 | 0.11 | ×4.5 | 1 |
| Diamond in Playtime certificate [efficiency 1] | 0.011 | 0.0035 | ×3.2 | 5 |
| Gold ingot in Bb coin [loyalty 10] | 0.056 | — | — | 1 |
| Iron ingot in Bb coin [loyalty 10] | 0.056 | — | — | 1 |
| Bb coin [loyalty 10] in Inactivity ticket [efficiency 1] | 0.091 | — | — | 1 |
| Inactivity ticket [efficiency 1] in Playtime certificate [efficiency 1] | 0.016 | 0.016 | ×1 | 1 |

##### Triangles: A→B→C composed against direct A→C (mid rates)

| A → B → C | Direct | Composed | Composed / direct | Shops (weakest leg) |
|---|---|---|---|---|
| Bb coin [loyalty 10] → Diamond → Emerald | 18 | 19.6 | ×1.09 | 1 |
| Bb coin [loyalty 10] → Diamond → Gold ingot | 18 | 13.2 | ×0.73 | 1 |
| Bb coin [loyalty 10] → Diamond → Inactivity ticket [efficiency 1] | 0.091 | 0.029 | ×0.32 | 1 |
| Bb coin [loyalty 10] → Diamond → Iron ingot | 18 | 15.8 | ×0.88 | 1 |
| Bb coin [loyalty 10] → Emerald → Gold ingot | 18 | 204 | ×11.3 | 1 |
| Bb coin [loyalty 10] → Emerald → Inactivity ticket [efficiency 1] | 0.091 | 0.11 | ×1.16 | 1 |
| Bb coin [loyalty 10] → Emerald → Iron ingot | 18 | 31.2 | ×1.73 | 1 |
| Diamond → Emerald → Gold ingot | 106 | 1,773 | ×16.8 | 1 |
| Diamond → Emerald → Inactivity ticket [efficiency 1] | 0.24 | 0.92 | ×3.89 | 1 |
| Diamond → Emerald → Iron ingot | 126 | 271 | ×2.15 | 1 |
| Diamond → Emerald → Netherite ingot | 0.0098 | 0.01 | ×1.03 | 1 |
| Diamond → Inactivity ticket [efficiency 1] → Playtime certificate [efficiency 1] | 0.0062 | 0.0037 | ×0.59 | 1 |
| Diamond → Netherite ingot → Playtime certificate [efficiency 1] | 0.0062 | 0.0057 | ×0.91 | 3 |

##### Block ↔ base

| Pair (base units) | Offers | Price per base unit |
|---|---|---|
| emerald|emerald | 18 | 1 |
| diamond|diamond | 1 | 1 |
| gold ingot|gold ingot | 3 | 1 |
| bamboo|bamboo | 1 | 0.016 |
| go to -8518,x,7189 to trade these|go to -8518,x,7189 to trade these | 1 | 1 |
| melon slice|melon slice | 1 | 1 |

Goods priced both in a block and in its base (each side ≥ minShops): price per base unit, block / base

| Currency | Items | Ratio block / base |
|---|---|---|
| Emerald | 29 | n 29, P25 0.5, median 1.13, P75 4.29 |
| Diamond | 29 | n 29, P25 0.83, median 1.5, P75 1.5 |

##### Price level of goods against the exchange rate

Per item with trusted markets in both currencies: implied rate = emerald median / currency median. Premium = graph rate / implied rate (how much dearer goods are in that currency at the exchange rate).

| Currency | Items in both | Graph rate (em) | Implied rate, median | Implied IQR | Premium |
|---|---|---|---|---|---|
| Diamond | 81 | 157 | 36.6 | 15.4–86.4 | ×4.29 |
| Bb coin [loyalty 10] | 8 | 19.6 | 9 | 5.43–38.3 | ×2.18 |

Diamond market / emerald market (items with both trusted), bucketed by the emerald price, and by the diamond price at the exchange rate:

| Price per unit (em) | By emerald price: items | median (IQR) | By diamond price: items | median (IQR) |
|---|---|---|---|---|
| < 0.1 em | 8 | ×38.6 (×5.45–×62.8) | 3 | ×1.09 (×0.91–×3.45) |
| 0.1–1 em | 40 | ×4.29 (×3.33–×10.8) | 14 | ×1.55 (×0.52–×3.88) |
| 1–10 em | 31 | ×2.38 (×1.09–×6.13) | 52 | ×4.29 (×2.23–×8.74) |
| 10–100 em | 2 | ×1.39 (×1.17–×1.6) | 9 | ×8.99 (×4.36–×18.8) |
| ≥ 100 em | 0 | — (—–—) | 3 | ×17.4 (×17.4–×21.8) |

Diamond-priced offers of goods: 2026; 970 (48%) cost exactly 1 Diamond or 1 Diamond block. Emerald-priced: 1353.

#### Items in several currencies

| Items with offers of goods for currencies | Count |
|---|---|
| All items | 1268 |
| In ≥ 2 currencies | 332 (26%) |
| With ≥ 2 trusted currency markets | 89 (7%) |
| Offers of items in ≥ 2 currencies | 1938 (53%) |
| Offers of items with ≥ 2 trusted markets at tight rates | 734 (20%) |

Dearer trusted market against the cheapest trusted market of the same item: n 98, P25 1.97, median 4.05, P75 8.16.

| Cheapest trusted market (items in ≥ 2) | Items |
|---|---|
| Emerald | 68 |
| Diamond | 15 |
| Bb coin [loyalty 10] | 4 |
| Playtime certificate [efficiency 1] | 2 |

#### Index candidates against the current Deal column

Offers of goods for graph currencies: 3636. "Flip": one judgement good, the other bad (±10 % neutral band). "Gap": factor between the two ratios. Deals: ≤ -75%.

| Candidate | Offers judged | Gained (no Deal % now) | Flips | Gap ≥ ×2 | Gap ≥ ×4 | Deals ≤ -75% | of which a current deal |
|---|---|---|---|---|---|---|---|
| A. Pooled median | 2643 | 0 | 80 (3%) | 366 (14%) | 173 (7%) | 264 | 114 |
| B. Pooled P25 | 2643 | 0 | 152 (6%) | 656 (25%) | 296 (11%) | 94 | 55 |
| C. Cheapest trusted market | 2484 | 0 | 89 (4%) | 336 (14%) | 232 (9%) | 175 | 120 |
| D. Median of market medians | 2484 | 0 | 93 (4%) | 295 (12%) | 162 (7%) | 300 | 128 |
| E. Existing getValue() (buy+sell, transitive) | 2679 | 0 | 105 (4%) | 386 (14%) | 175 (7%) | 277 | 109 |
| C′. Cheapest trusted market, tight rates only | 2382 | 0 | 87 (4%) | 328 (14%) | 228 (10%) | 168 | 119 |

Current Deals filter on these offers (same-currency only): 142.

##### Robustness: index moved by dropping the cheapest offer of the item (items in ≥ 2 currencies)

| Candidate | Items | Median move | P90 move | Moves ≥ ×1.5 |
|---|---|---|---|---|
| A. Pooled median | 264 | ×1.17 | ×1.98 | 68 (26%) |
| B. Pooled P25 | 264 | ×1.36 | ×3.29 | 113 (43%) |
| C. Cheapest trusted market | 226 | ×1 | ×3.35 | 59 (26%) |
| D. Median of market medians | 226 | ×1 | ×1.62 | 41 (18%) |

#### Largest disagreements (C′, one offer per item)

Markets: emerald-equivalents per unit (independent shops); * = untrusted.

| # | Offer | em/unit | Deal now | Index (C′) | Gap | Markets |
|---|---|---|---|---|---|---|
| 1 | 1 Armadillo scute for 2 Emerald | 2 | ≈+14% | −99% | ×179 | Emerald 1.5* (1); Diamond 314 (2) |
| 2 | 32 Cherry leaves for 1 Diamond | 4.9 | −50% | +999% | ×126 | Emerald 0.078 (2); Diamond 9.81 (2) |
| 3 | 32 Mangrove leaves for 1 Diamond | 4.9 | 0% | +999% | ×62.8 | Emerald 0.078 (2); Diamond 4.9 (3) |
| 4 | 16 Nether wart block for 2 Diamond | 19.6 | +300% | +999% | ×62.8 | Emerald 0.078 (2); Diamond 4.9 (2) |
| 5 | 16 Mangrove roots for 2 Diamond | 19.6 | +300% | +999% | ×62.8 | Emerald 0.078 (2); Diamond 4.9 (3) |
| 6 | 1728 Raw copper block for 30 Diamond block | 24.5 | −63% | +999% | ×52.3 | Emerald 1.27 (2); Diamond 66.2 (5) |
| 7 | 32 Oak leaves for 1 Diamond | 4.9 | ≈0% | +999% | ×44.8 | Emerald 0.11 (2); Diamond 4.9* (1) |
| 8 | 1728 Bamboo for 9 Diamond | 0.82 | ≈−70% | +999% | ×43.3 | Emerald 0.063 (9); Diamond 0.82* (1) |
| 9 | 1728 Quartz block for 3 Diamond block | 2.45 | −57% | +999% | ×29.3 | Emerald 0.2 (2); Diamond 5.72 (5) |
| 10 | 1 Red dye for 1 Emerald | 1 | ≈−66% | −99% | ×27.4 | Emerald 0.78* (1); Diamond 80.9 (2) |

#### Golden carrot

Markets: Emerald 0.49 (8); Diamond 9.81 (6). Pooled median 2.45, P25 0.49, cheapest market 0.49, median of markets 5.15, getValue 2.45 em.

| Offer | em/unit | Deal now | A | B | C | D | E | C′ | Within market × premium |
|---|---|---|---|---|---|---|---|---|---|
| 64 Golden carrot for 2 Emerald block | 0.28 | −43% | −89% | −43% | −43% | −95% | −89% | −43% | ×0.57 × ×1 |
| 64 Golden carrot for 2 Emerald block | 0.28 | −43% | −89% | −43% | −43% | −95% | −89% | −43% | ×0.57 × ×1 |
| 64 Golden carrot for 2 Emerald block | 0.28 | −43% | −89% | −43% | −43% | −95% | −89% | −43% | ×0.57 × ×1 |
| 32 Golden carrot for 10 Emerald | 0.31 | −37% | −87% | −37% | −37% | −94% | −87% | −37% | ×0.63 × ×1 |
| 64 Golden carrot for 3 Emerald block | 0.42 | −14% | −83% | −14% | −14% | −92% | −83% | −14% | ×0.86 × ×1 |
| 16 Golden carrot for 1 Emerald block | 0.56 | +14% | −77% | +14% | +14% | −89% | −77% | +14% | ×1.14 × ×1 |
| 1 Golden carrot for 1 Emerald | 1 | +103% | −59% | +103% | +103% | −81% | −59% | +103% | ×2.03 × ×1 |
| 16 Golden carrot for 2 Emerald block | 1.13 | +129% | −54% | +129% | +129% | −78% | −54% | +129% | ×2.29 × ×1 |
| 64 Golden carrot for 1 Diamond | 2.45 | −75% | 0% | +398% | +398% | −52% | 0% | +398% | ×0.25 × ×19.9 |
| 64 Golden carrot for 1 Diamond | 2.45 | −75% | 0% | +398% | +398% | −52% | 0% | +398% | ×0.25 × ×19.9 |
| 64 Golden carrot for 1 Diamond | 2.45 | −75% | 0% | +398% | +398% | −52% | 0% | +398% | ×0.25 × ×19.9 |
| 1728 Golden carrot for 4 Diamond block | 3.27 | −67% | +33% | +564% | +564% | −37% | +33% | +564% | ×0.33 × ×19.9 |
| 1 Golden carrot for 4 Emerald | 4 | +713% | +63% | +713% | +713% | −22% | +63% | +713% | ×8.13 × ×1 |
| 1 Golden carrot for 4 Emerald | 4 | +713% | +63% | +713% | +713% | −22% | +63% | +713% | ×8.13 × ×1 |
| 16 Golden carrot for 1 Diamond | 9.81 | 0% | +300% | +999% | +999% | +90% | +300% | +999% | ×1 × ×19.9 |
| 16 Golden carrot for 1 Diamond | 9.81 | 0% | +300% | +999% | +999% | +90% | +300% | +999% | ×1 × ×19.9 |
| 64 Golden carrot for 8 Diamond | 19.6 | +100% | +700% | +999% | +999% | +281% | +700% | +999% | ×2 × ×19.9 |
| 4 Golden carrot for 1 Diamond | 39.2 | +300% | +999% | +999% | +999% | +662% | +999% | +999% | ×4 × ×19.9 |
| 1 Golden carrot for 1 Diamond | 157 | +999% | +999% | +999% | +999% | +999% | +999% | +999% | ×16 × ×19.9 |

#### Interactions

| What C′ changes | Offers |
|---|---|
| Judged by C′ (and judged now) | 2382 |
| In their item's cheapest market (C′ = Deal % now) | 1803; differ from the app: 0 |
| Changed by > 1 % | 513 |
| ↳ own market trusted, dearer than the cheapest market | 372 |
| ↳ own market thin (stays an estimate ≈) | 141 |
| Own market trusted and judged cheaper by C′ than now | 0 |

Verdict changes (±10 % neutral band; ≈ = estimate), offers whose verdict changes:

| Now → proposed | Offers |
|---|---|
| fair → bad | 137 |
| good → bad | 81 |
| ≈fair → ≈good | 10 |
| ≈fair → ≈bad | 9 |
| ≈bad → ≈fair | 5 |
| good → fair | 4 |
| ≈bad → ≈good | 4 |
| ≈good → ≈bad | 2 |

Deals filter (≤ -75%, no estimates): 142 now, 120 proposed; 0 added, 22 dropped.

| Deal dropped | em/unit | Deal now | Proposed | Markets |
|---|---|---|---|---|
| 8 Dried kelp block for 1 Emerald block | 1.13 | −87% | −72% | Diamond 4.09 (2); Emerald 9 (4) |
| 64 Map for 1 Diamond | 2.45 | −75% | −55% | Emerald 5.5 (2); Diamond 9.81 (2) |
| 64 Bone meal for 1 Emerald block | 0.14 | −75% | −48% | Diamond 0.27 (2); Emerald 0.56 (3) |
| 64 Golden carrot for 1 Diamond | 2.45 | −75% | +398% | Emerald 0.49 (8); Diamond 9.81 (6) |
| 64 Green dye for 1 Emerald block | 0.14 | −87% | −61% | Diamond 0.36 (4); Emerald 1.13 (2) |
| 64 Paper for 3 Emerald block | 0.42 | −83% | −48% | Diamond 0.82 (3); Emerald 2.46 (2) |
| 1728 Prismarine bricks for 3 Diamond block | 2.45 | −75% | +106% | Emerald 1.19 (2); Bb coin [loyalty 10] 2.45* (1); Diamond 9.81 (2) |
| 1728 Cactus for 1 Diamond | 0.091 | −80% | −35% | Emerald 0.14 (7); Diamond 0.45 (2) |
| 1728 Prismarine for 10 Diamond | 0.91 | −81% | +45% | Emerald 0.63 (3); Bb coin [loyalty 10] 1.23* (1); Diamond 4.9 (3) |
| 1728 Yellow dye for 4 Diamond | 0.36 | −93% | −64% | Emerald 1 (2); Diamond 4.9 (3) |
| 1728 Brick for 2 Diamond | 0.18 | −93% | −27% | Emerald 0.25 (3); Diamond 2.54 (2) |
| 32 Cobblestone for 1 Emerald | 0.031 | −75% | −66% | Diamond 0.091 (3); Emerald 0.13 (4) |
| 64 Honeycomb block for 2 Diamond | 4.9 | −94% | −46% | Emerald 9 (2); Diamond 80.9 (2) |
| 1728 Ink sac for 1 Diamond block | 0.82 | −83% | −58% | Bb coin [loyalty 10] 0.92* (1); Emerald 1.97 (2); Diamond 4.9 (4) |
| 16 Glass for 1 Emerald | 0.063 | −85% | −66% | Diamond 0.18 (3); Emerald 0.42 (3) |
| 16 Raw copper block for 1 Diamond | 9.81 | −85% | +675% | Emerald 1.27 (2); Diamond 66.2 (5) |
| 1728 Stick for 1 Diamond | 0.091 | −80% | +191% | Emerald 0.031 (2); Diamond 0.45 (2) |
| 1728 Packed ice for 6 Diamond | 0.54 | −78% | −11% | Bb coin [loyalty 10] 0.61 (2); Emerald 1.57 (2); Diamond 2.45 (4) |
| 1728 Soul sand for 1 Diamond | 0.091 | −96% | −72% | Emerald 0.32 (2); Diamond 2.5 (2) |
| 64 Golden carrot for 1 Diamond | 2.45 | −75% | +398% | Emerald 0.49 (8); Diamond 9.81 (6) |
| 64 Golden carrot for 1 Diamond | 2.45 | −75% | +398% | Emerald 0.49 (8); Diamond 9.81 (6) |
| 27 Totem of undying for 4 Diamond | 23.2 | −85% | +158% | Emerald 9 (8); Bb coin [loyalty 10] 19.6 (2); Diamond 157 (9) |

Best per item, items in ≥ 2 currencies: is the pick the cheapest offer in emerald-equivalents?

| Pick by | Pick dearer than the cheapest | Median factor | P90 factor |
|---|---|---|---|
| Now | 54 (16%) | ×1.92 | ×17.4 |
| Proposed | 11 (3%) | ×1.79 | ×1.94 |

Sort by Deal: 87 of the 100 best offers now stay among the 100 best proposed.

### B. `npx tsx scripts/price-graph.ts`

#### Graph

| Markets (pairs, in stock) | Count | Trusted (≥ minShops) |
|---|---|---|
| goods | 1647 | 532 |
| exchange | 27 | 16 |
| other | 303 | 30 |

#### Predicting a hidden market

187 trusted goods markets whose item has another trusted market; each is hidden in one of 5 folds and its median predicted from everything else. Error: factor between predicted and actual median.

| Model | Predicted | Median error | P75 error | Within ×1.5 | Within ×2 | Bias (actual / predicted, median) |
|---|---|---|---|---|---|---|
| X: Today: other markets at the exchange rate (median) | 134 | ×3.2 | ×8.99 | 22 (16%) | 39 (29%) | ×1 |
| X-min: Cheapest other market at the exchange rate (C′ idea) | 134 | ×3.13 | ×8.99 | 18 (13%) | 37 (28%) | ×1.11 |
| CPD: Country-Product-Dummy (goods for currencies) | 145 | ×2.62 | ×4.64 | 24 (17%) | 50 (34%) | ×0.93 |
| Graph: Least squares on all trades (HodgeRank) | 153 | ×2.45 | ×4.68 | 32 (21%) | 55 (36%) | ×1.24 |
| Graph+X: All trades, exchange markets ×20 weight | 153 | ×2.64 | ×5.13 | 25 (16%) | 54 (35%) | ×1.31 |
| CPD-slope: CPD with a slope per currency | 145 | ×2.52 | ×4.83 | 32 (22%) | 58 (40%) | ×0.99 |

Median error by the hidden market's currency:

| Currency | Markets | X | CPD | Graph | CPD-slope |
|---|---|---|---|---|---|
| Diamond | 62 | ×3.29 | ×2.68 | ×2.3 | ×2.74 |
| Bb coin [loyalty 10] | 7 | ×2.11 | ×2.21 | ×2.04 | ×2.07 |
| Emerald | 58 | ×3.52 | ×2.66 | ×2.71 | ×2.69 |
| Playtime certificate [efficiency 1] | 5 | ×1.61 | ×2.69 | ×2.41 | ×1.83 |
| Netherite ingot | 2 | ×1.75 | ×1.86 | ×2 | ×41 |

##### A thin market: one shop's offer, the model, or both?

Markets with ≥ 3 independent shops. Truth: the median of the market's other offers. "One offer": that offer alone as the market price. Model: the hidden-market prediction above. Blend: geometric mean of the two.

| Model | Offers | One offer: median error | Model | Blend | One offer within ×2 | Model within ×2 | Blend within ×2 |
|---|---|---|---|---|---|---|---|
| CPD | 467 | ×1.89 | ×2.87 | ×2.03 | 264 (57%) | 138 (30%) | 223 (48%) |
| Graph | 493 | ×1.93 | ×2.53 | ×2.06 | 276 (56%) | 168 (34%) | 234 (47%) |
| X | 409 | ×2 | ×2.91 | ×2.2 | 214 (52%) | 141 (34%) | 189 (46%) |

Fitting the whole graph (1977 markets) takes about 45 ms in Node.

#### Currency price levels (emeralds per currency unit)

Exchange: the currency graph's mid rate. CPD and Graph: one level per currency from goods prices (a purchasing power parity). CPD-slope: the level depends on how dear the good is (implied at a good worth 0.1, 1, 10 and 100 em).

| Currency | Goods markets | Exchange | CPD | Graph | Slope | at 0.1 em | at 1 em | at 10 em | at 100 em |
|---|---|---|---|---|---|---|---|---|---|
| Emerald | 537 | 1 | 1 | 1 | 1 | 1 | 1 | 1 | 1 |
| Netherite ingot | 34 | 15,978 | 767 | 1,804 | 0.94 | 341 | 392 | 450 | 518 |
| Diamond | 929 | 157 | 33.8 | 36.6 | 1.13 | 46.1 | 34.4 | 25.7 | 19.2 |
| Gold ingot | 10 | 1.49 | 0.3 | 0.31 | 0.83 | 0.12 | 0.17 | 0.25 | 0.37 |
| Iron ingot | 11 | 1.39 | 0.37 | 0.4 | 0.3 | 0.043 | 0.21 | 1.07 | 5.38 |
| Bb coin [loyalty 10] | 76 | 19.6 | 8.61 | 8.24 | 0.83 | 6.27 | 9.23 | 13.6 | 20 |
| Inactivity ticket [efficiency 1] | 3 | 288 | 72 | 86.8 | 1 | 29.2 | 29.2 | 29.2 | 29.2 |
| Playtime certificate [efficiency 1] | 47 | 25,264 | 3,571 | 4,994 | 0.64 | 56.1 | 130 | 301 | 695 |

#### Coverage of in-stock offers (goods for graph currencies)

| Deal % now → CPD-slope | Offers |
|---|---|
| same currency → model reference from other markets | 1631 |
| none → none (only its own market) | 889 |
| same currency → none (only its own market) | 620 |
| estimate ≈ → model reference from other markets | 412 |
| none → model reference from other markets | 68 |
| estimate ≈ → none (only its own market) | 16 |

#### Golden carrot

Index (CPD-slope item value): 1.07 em; CPD: 1.02 em.

| Currency | Shops | Median (currency) | CPD-slope predicts | CPD predicts | Exchange rate predicts (from the other markets) |
|---|---|---|---|---|---|
| Emerald | 8 | 0.49 | 1.07 | 1.02 | 9.81 |
| Diamond | 6 | 0.063 | 0.031 | 0.03 | 0.0031 |

#### Totem of undying

Index (CPD-slope item value): 15.2 em; CPD: 15.5 em.

| Currency | Shops | Median (currency) | CPD-slope predicts | CPD predicts | Exchange rate predicts (from the other markets) |
|---|---|---|---|---|---|
| Bb coin [loyalty 10] | 2 | 1 | 1.04 | 1.8 | 4.23 |
| Emerald | 8 | 9 | 15.2 | 15.5 | 88.3 |
| Diamond | 9 | 1 | 0.62 | 0.46 | 0.091 |

### C. `npx tsx scripts/price-graph-main.ts`

#### 1. Shrinkage estimated from the data

One shop's price around its market: σ = 0.6 (log), ×1.82 typical, from 1745 offers of markets with ≥ 3 shops.
A market around the graph (hidden-market prediction, 153 markets): shrinkage k = σ²/τ² = 0.2 shops.
So a market's own median weighs shops / (shops + 0.2): 1 shop 83%, 2 shops 91%, 3 shops 94%, 5 shops 96%, 10 shops 98%.

Check on a simulated one-shop market: each offer of a market with ≥ 3 shops is the only data in its market (the graph prediction hides the market); truth is the median of the other offers.

| k (shops) | Weight of the one offer | Median error | P75 error | Within ×2 |
|---|---|---|---|---|
| 0 (own offer only) | 100% | ×1.93 | ×4 | 276 (56%) |
| 0.2 (estimated) | 83% | ×1.79 | ×3.35 | 267 (54%) |
| 0.25 | 80% | ×1.82 | ×3.43 | 267 (54%) |
| 0.5 | 67% | ×1.82 | ×3.22 | 284 (58%) |
| 1 | 50% | ×2 | ×3.13 | 249 (51%) |
| 2 | 33% | ×2.11 | ×3.24 | 232 (47%) |
| 4 | 20% | ×2.15 | ×3.58 | 221 (45%) |
| ∞ (graph only) | 0% | ×2.35 | ×4.13 | 188 (38%) |

Full fit of 1977 markets: about 80 ms in Node; 1363 items and currencies connected to Emerald.

#### 2. Strategies compared

3636 in-stock offers of goods for graph currencies; 332 items in ≥ 2 currencies. Deals: confident (own market ≥ 2 shops) and ≤ -75%.

| Strategy | Judged | of which ≈ | Flips vs today | Deals | Best per item picks a dearer offer | Top 100 shared with today | Golden carrot A / B | Totem 27 for 4 Diamond |
|---|---|---|---|---|---|---|---|---|
| Today: same-currency median, else ≈ at exchange rates | 2679 | 428 | 0 | 142 | 54 (16%) | 100 | +14% / −75% | −85% |
| C′: cheapest trusted market at tight rates (raw medians) | 2679 | 428 | 87 | 120 | 11 (3%) | 87 | +14% / +398% | +158% |
| G1: graph only, in the offer's currency | 2731 | 480 | 211 | 182 | 123 (37%) | 58 | −45% / −48% | −64% |
| G2: one index per item in emeralds, offers at exchange rates | 2731 | 480 | 396 | 119 | 0 (0%) | 52 | −45% / +141% | +66% |
| G3a: mixed graph, in the offer's currency | 2731 | 480 | 15 | 136 | 127 (38%) | 96 | +12% / −74% | −85% |
| G3: mixed graph + cheapest market at tight rates | 2731 | 480 | 97 | 121 | 17 (5%) | 87 | +12% / +389% | +156% |
| G4: G3, other currency only when ≥ ×1.5 cheaper | 2731 | 694 | 153 | 102 | 46 (14%) | 70 | +12% / +389% | +156% |

Median Deal % of confident offers: in their own market a typical offer should be near 0%. For items sold in only one currency there is nothing cheaper to compare with, so a cash judgement should be near 0% too.

| Offers | Today | C′ | G1 | G2 | G3a | G3 | G4 |
|---|---|---|---|---|---|---|---|
| Emerald offers, all items | 0% (989) | 0% (989) | 0% (989) | 0% (989) | 0% (989) | 0% (989) | 0% (949) |
| Diamond offers, all items | 0% (1159) | 0% (1159) | 0% (1159) | +362% (1159) | 0% (1159) | 0% (1159) | 0% (987) |
| Diamond offers, items sold only for Diamond | 0% (418) | 0% (418) | 0% (418) | +362% (418) | 0% (418) | 0% (418) | 0% (418) |
| Emerald offers, items sold only for Emerald | 0% (336) | 0% (336) | 0% (336) | 0% (336) | 0% (336) | 0% (336) | 0% (336) |
| Diamond offers, items also sold for Emerald | 0% (351) | +384% (351) | +2% (351) | +371% (351) | 0% (351) | +380% (351) | +384% (338) |

#### 3. G4: which offers get another currency as yardstick

Best per item: how much dearer the pick is than the item's cheapest offer, where it is not the cheapest:

| Strategy | Items | Median | P90 | Max | Within ×1.5 |
|---|---|---|---|---|---|
| Today | 54 | ×1.92 | ×17.4 | ×105 | 19 (35%) |
| G3 | 17 | ×1.9 | ×1.9 | ×4.46 | 4 (24%) |
| G4 | 46 | ×1.33 | ×1.9 | ×4.46 | 32 (70%) |

| Offers | Offers | Items |
|---|---|---|
| diamond offers judged against a cheaper currency | 577 | 206 |
| emerald offers judged against a cheaper currency | 80 | 26 |
| bb coin [loyalty 10] offers judged against a cheaper currency | 35 | 24 |

Golden carrot, all offers (today → G4):

| Offer | em/unit | Today | G4 |
|---|---|---|---|
| 64 for 2 Emerald block | 0.28 | −43% | −44% |
| 64 for 2 Emerald block | 0.28 | −43% | −44% |
| 64 for 2 Emerald block | 0.28 | −43% | −44% |
| 32 for 10 Emerald | 0.31 | −37% | −38% |
| 64 for 3 Emerald block | 0.42 | −14% | −16% |
| 16 for 1 Emerald block | 0.56 | +14% | +12% |
| 1 for 1 Emerald | 1 | +103% | +100% |
| 16 for 2 Emerald block | 1.13 | +129% | +125% |
| 64 for 1 Diamond | 2.45 | −75% | +389% |
| 64 for 1 Diamond | 2.45 | −75% | +389% |
| 64 for 1 Diamond | 2.45 | −75% | +389% |
| 1728 for 4 Diamond block | 3.27 | −67% | +553% |
| 1 for 4 Emerald | 4 | +713% | +698% |
| 1 for 4 Emerald | 4 | +713% | +698% |
| 16 for 1 Diamond | 9.81 | 0% | +999% |
| 16 for 1 Diamond | 9.81 | 0% | +999% |
| 64 for 8 Diamond | 19.6 | +100% | +999% |
| 4 for 1 Diamond | 39.2 | +300% | +999% |
| 1 for 1 Diamond | 157 | +999% | +999% |

Paper, all offers (today → G4):

| Offer | em/unit | Today | G4 |
|---|---|---|---|
| 64 for 3 Emerald block | 0.42 | −83% | −52% |
| 1728 for 5 Diamond | 0.45 | −44% | −49% |
| 1728 for 6 Diamond | 0.54 | −33% | −38% |
| 1728 for 1 Diamond block | 0.82 | 0% | −8% |
| 1728 for 1 Diamond block | 0.82 | 0% | −8% |
| 64 for 1 Diamond | 2.45 | +200% | +177% |
| 32 for 16 Emerald block | 4.5 | +83% | +408% |

One-shop goods markets of items with other markets: 385. The mixed graph moves their reference from the lone shop's price by ×1.09 at the median (P90 ×1.27).
