# ADR-059: Bargains and the Opportunities Dialog

## Status
**Implemented** - 2026-12. A first tab of the Flips dialog (ADR-044, ADR-047),
renamed **Opportunities**. Builds on the item identity of ADR-018 and the
values of ADR-019.

## Context

Players asked for "just good deals that make a good amount of money":
expensive items and currencies that happen to sell far below what they usually
cost, such as a vote diamond for 3 playtime certificates where the other shops
ask 4 to 8. Neither the Deal % nor the Flips dialog finds them. Measured on the
live data (7,213 trades, 20 December 2026):

- **The Deal % hides them.** That vote diamond showed **≈−61%**: its
  certificate market has too few independent shops (ADR-018 §2), so the Deal %
  is an estimate, and an estimate never counts as a deal (ADR-037). Rare,
  expensive items are exactly the ones with thin markets.
- **Sorting by Deal % favours cheap bulk.** The best percentages are
  −90 % on 1,728 tulips or mud, worth a few diamonds altogether.
- **Ranking by what the Deal % saves in emeralds lets in near-market prices
  of very dear items:** −6 % on renamed spawn eggs worth hundreds of
  diamonds came second.
- **Comparing with the next-cheapest offer** works with two offers, but makes
  a bargain of a price many shops share (the next one is the same) and invents
  savings in two-offer markets with one absurd price ("1 Event coin → 4 Diamond
  block" would save 4,949 diamonds against a shop asking 5 coins for 2 blocks).

## Decision

1. **A bargain** (`valuation/bargains.ts`) is, for one item and one currency
   (single-cost, tradable offers outside hidden shops, compared in base units
   as everywhere else), the cheapest offer when:
   - it is at least **15 %** below the **usual price**: the median of the
     *other owners'* prices, each owner counted once at their cheapest. The
     seller's own shops never make their usual price, and a price most owners
     ask is no bargain;
   - it sells a **currency** (the currency graph's, ADR-019) or an item worth
     at least **2 diamonds** each;
   - one use of the trade saves at least **5 diamonds** at market value, the
     saving counted as at most what the trade gives is worth (a lone dear offer
     cannot make a bargain worth more than the item).

   Bargains rank by that value, so certificates, diamonds and netherite share
   one scale. Of equal prices, the offer with the most stock is the card; the
   others are counted ("same price at 2 other shops").

2. **Its card** (`dialogs/bargains-panel.ts`) reads like a flip's: "Saves 5
   Playtime certificate" (in the currency paid, in blocks for whole numbers of
   blocks or large amounts), "−63%", "≈ 952 Diamond" (left out when paid in
   diamonds), "+ Cart"; the trade give → get at its shop (a link to the map);
   then "Usually 8 Playtime certificate at 2 other owners · 2 in stock". The
   number of other owners shows how thin the market is; the player judges.
   "+ Cart" adds the trade once and leaves the route order alone.

3. **The Opportunities dialog.** The Flips dialog, renamed, holds three tabs:
   **Bargains** (first, what the header button opens the first time),
   **Round trips** (the flips) and **Chains**. Each tab is drawn when it
   shows. The dialog's frame is built on its first opening and kept, as the
   help's and the cart's (ADR-066 §7): it opens again on the tab it was left
   on, each panel where it was scrolled, its cards drawn again in place with
   the data now (a chain scan of the same data is not run again). The flip
   alert's bell stays in the header, and its notification opens the Round
   trips tab (`app.exchangeRates.open('flips', 'flips')`). The header button
   reads "Opportunities: bargains and flips"; the internal ids
   (`#flips-dialog`, `#open-flips`, `DIALOG_IDS.FLIPS`) stay. On a phone the
   title is only read by screen readers, so the three tabs, the bell and ✕
   fit on one line.

On the live data: 45 bargains in 55 ms on the main thread (no worker needed),
the vote diamond first ("Saves 5 Playtime certificate"), then elytras for one
certificate, heavy cores, netherite and golden apples.

## Consequences

### Positive
- The deals that make a difference are one tap away, whatever the currency.
- Thin markets are shown, not hidden: the card says how many owners the usual
  price comes from.
- No new request, store, Worker or contract; ~0.7 kB brotli in the lazy
  `exchange-rates-dialog` chunk.

### Negative
- Against one or two other owners, one silly price can still make a bargain
  that isn't one; the card's "at 1 other shop" is the warning.
- A buying shop that pays a lot for what you hold reads as a bargain in the
  item you get ("1 Vote diamond → 64 Diamond block, saves 0.3 Vote diamond"),
  which is right but reads oddly.
- The rename touches every test step that named the Flips dialog.

## Alternatives Considered

| Alternative | Why not |
|-------------|---------|
| A "big deals" trade filter in the table, Deal % × value | Misses thin markets (estimates), the user's own example among them |
| Compare with the next-cheapest offer | A shared cheap price looks like a bargain; one absurd price makes a giant one |
| Compare with the market's reference price (ADR-018) | Needs more independent shops than rare items have |
| Require a buyer (resale) | That is a flip or a chain, which the other tabs already find |
| Keep the name "Flips" | A bargain is no round trip |
