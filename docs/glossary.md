# Domain Glossary

This glossary defines domain-specific terms used throughout the Shop Trades codebase.

## Minecraft Concepts

### Overworld
The main dimension in Minecraft. Coordinates are displayed in **green** in the UI. All standard coordinates without dimension qualification refer to the Overworld.

### Nether (The Nether)
A hell-like dimension accessible through portals. Has an **8:1 coordinate ratio** with the Overworld:
- Moving 1 block in the Nether = moving 8 blocks in the Overworld
- `netherCoords * 8 = overworldEquivalent`
- Displayed in **red** in the UI

### The End
A separate dimension with no coordinate relationship to other dimensions. Displayed with `E` world indicator.

### Portal
A gateway structure that allows travel between dimensions. In routing, portals are special stops inserted when the route crosses dimensions.

## Trading Concepts

### Trade
A shop offer where players give certain items to receive other items. Structure:
```typescript
interface Trade {
    resultName: string;      // What you receive
    resultAmount: number;    // How many you receive
    item1: Item;            // Primary cost
    item2?: Item;           // Optional secondary cost
    x, y, z: number;        // Shop location
    world: string;          // Dimension
}
```

### Cost / Give
The items a player must provide to complete a trade. Can be one or two different item types.

### Result / Want
The items a player receives from completing a trade.

### Trade Line
A trade written in the order it happens: what you give, "→", what you get, e.g. **8× Diamond block → 1728× Emerald block**. Every trade outside the trade table reads this way (cart, shared cart, route stops and the copied route, navigation, the results map, the Opportunities dialog), with the get side the stronger one (`src/trade-line.ts`). The table keeps its Item | Cost columns, and the search fields stay Buying | Paying.

### Renamed Item
An item the seller renamed in an anvil, e.g. dirt named "Diamond". A shop takes only that exact stack, so the app shows and prices it as its type with the name in quotes, **Dirt “Diamond”**, on both sides of a trade (in the Item column: "Dirt" with the quoted name as its label): it never counts as the item it is named after (no Diamond medians, rates, flips, price alerts or Deal % from it), though searching "diamond" still finds it. A name that only repeats the type is the plain item. Server and community currencies and claim blocks (BB Coin, Sponsor Token, SoTA, protection blocks) are named items that keep their name, but only on their own item type (`src/named-items.ts`); filled shulker boxes and bundles show their name as a label ([ADR-018](adr/018-trade-deviation-model.md)).

### Stock
The number of times a trade can be completed. `0` means out of stock (displayed with special styling).

### Full Chest
A shop whose sold items, counted from their stock, fill every slot of a double chest (54): there is no room for the payment, so the game refuses the trade. Its trades stay listed, struck through, but count nowhere: no prices, deals, best offers, alerts, flips or history ([ADR-038](adr/038-full-chests.md)).

### Identical Trades
Trades that one shop lists more than once: the same items (type, name, amount, enchantments, lore) for the same payment. They hand out one pile, so the shop data pipeline shows them as **one** trade with the highest of their stocks (never the sum). Only items the feed **fully describes** are merged; items whose differences the feed leaves out (potions, written books, map art, enchanted books without their enchantments, fish and axolotl buckets, goat horns, banners, bundles, dyed armour, a shulker box of any of these, …) look alike but may differ in game, so each listing keeps its own row ([ADR-045](adr/045-identical-trades.md)).

### Shop
A shopkeeper at specific coordinates that offers trades. The shop data gives most shops a **name** (the shopkeeper's name tag, e.g. "End Item Vendor") and an **owner** (the player). Both are kept out of the trade table and shown where a player looks for the shop: the map dialog, route stops, the cart, the navigation tooltip, and the distance cell's tooltip.

### Picture Filter
Limits the results to the trades that sell one map art picture, in every shop, whatever their item is called: what a picture's tag on the Art view (or the viewer's "N trades →") searches. Shown as a removable "picture" pill and kept in the URL (`?art=…&artname=…`); the trades are told by the map art index, so it shows nothing until that has loaded ([ADR-058](adr/058-views-over-one-search.md)).

### Shop Filter
Limits the results to one owner's shops, or to one named shop of that owner. Set by picking a shop or owner in the Buying field's menu (typed, or from **Shops & owners**), or with "All N trades →" on the map. Shown as a removable pill under the search and kept in the URL (`?owner=…&shop=…`).

### Admin Shop
One of the server's own shops (the spawn villagers), which the shops Worker appends to the feed (ADR-024): from the community mapper, and the ones players added from the game mod's trade window (**reported shops**, [ADR-048](adr/048-reported-shops.md)). Owner `Server Admins` (`ADMIN_SHOP_OWNER`), fixed prices and unlimited stock. The `stock` value is a placeholder, shown as ∞ and never used for ranking. Pick **Admin shops** in the Buying menu to see only them (`?owner=Server+Admins`). Together they count as one independent shop ([ADR-024](adr/024-admin-shops.md)).

### Independent Shop
A shop that is more than **16 blocks** away from other shops **and** has a different owner. Shops of one owner count as one source wherever they are, which prevents price manipulation through proximity or through one player's chain of shops (see [ADR-001](adr/001-price-aggregation-design.md)).

### Map Art Picture
What a filled map looks like: the game's 128 × 128 map colour indices, which a player with the game mod saw (the server only sends a map's picture for maps in the player's inventory or in nearby item frames) and added from the mod's map art gallery, with its name and where it was seen. Every one is in the website's **Map Art view** (`#map-art`, a tab under the search that follows it), with the item frames it hangs in and the shops that sell it; one linked to a shop's item (by its type and name, not its price; a bundle has one picture per slot) also shows in that trade's details. Only published from trusted accounts ([ADR-049](adr/049-map-art-pictures.md), [map-art.md](map-art.md)).

### Near Copy
A map art picture that shows the same as another but for a few pixels: a map made again of the same place, a marker that moved, a copy someone signed. Two maps' difference is the share of their 16,384 pixels whose colour differs (pixel by pixel, not by colour counts), a pixel only shaded otherwise counting a quarter: a map of an area made again shades its blocks again by height. The hourly snapshot job finds the near copies of each new map among the 40 maps most like it by colour; the **Map Art view** stacks photos within 1 % of each other as one **stack**, the original (the oldest) in front with ×N on it, and its viewer steps through the copies and marks what differs. Trusted players unstack pictures that only look alike (signs a letter apart) and stack ones that are the same ([ADR-049](adr/049-map-art-pictures.md) section 17).

### Collectable
One of the server's own items in the shop data, an item a player can't make with a vanilla client: it has lore, a glint on an item that can't be enchanted, or an enchantment above the game's highest level (Infinity 69 on a ticket), or is rare by nature (the dragon egg, one a world). Certificates, coins, vouchers, named gear sets, the server's mob eggs, claim blocks and joke items like Nerchius Poop. One per type and name (a voucher's serial number is a variant). Players' game mods add the ones they see, with the item frames they hang in and where a dragon egg is placed; the row's pin shows them all on one map. Listed in the **Collectables view** (`#collectables`, a tab under the search, whose Buying field also finds them by name and lore), drawn as the game draws them, each with a button to its trades ([ADR-057](adr/057-collectables-and-item-textures.md)).

### Bargain
An offer of an expensive item or a currency far below what the other owners ask for it, listed on the **Bargains** tab, the first of the **Opportunities** dialog: for each item and currency the cheapest offer, when it is at least 15 % below the **usual price** (the median of the other owners' prices, each owner once at their cheapest, never the seller's own shops), sells a currency or an item worth 2 diamonds or more, and saves at least 5 diamonds a trade at market value. Unlike the **Deal %**, it needs only one other owner, so rare items with thin markets (vote diamonds, certificates) count. A card reads "Saves 5 Playtime certificate −63% ≈ 952 Diamond", the trade give → get at its shop, then "Usually 8 Playtime certificate at 2 other owners · 2 in stock"; the most saved first; "+ Cart" adds the trade ([ADR-059](adr/059-bargains-and-opportunities.md)).

### Flip
A profitable round trip between two shops of different owners: buy an item at one shop and sell it to the other for more of the same currency. Listed on the **Round trips** tab of the **Opportunities** dialog (its own header button, a rising arrow; until 2026-12 the Flips dialog), each card told as one trip: the profit per trip (with the price difference in %), then two steps that read give → get, **1** "7 Diamond block → 1,728 Emerald block at ORES" and **2** "1,728 Emerald block → 12 Diamond block at Money Talks" (trade uses limited by stock, leftovers counted as lost and named). All money on a card is in one unit: the currency's block when every total is a whole number of blocks, else its base item; the shop's own lots ("16 Emerald block → 1 Diamond, 108 times") are in the tooltip. "+ Cart" hands both trades to the route planner. The same deal at several pairs of same-named shops (same owners, quantities and totals, other places) is one card with a muted "×3" by the profit; it tells, links to and adds the nearest pair ("6.0k blocks apart · nearest of 3"), and counts once in the flip alert's top 3 ([ADR-044](adr/044-flip-alert.md)).

### Trade Chain
A sequence of up to 20 trades, done in order, that turns a currency (e.g. 8 Bb coin) into more value: each shop takes what the one before gave, so a chain can go through other currencies and barter shops, which a **Flip** cannot. Profit counts the end and any leftover currency at its sell rate (what shops pay in emeralds), so it can be cashed in; a card shows the profit in diamonds ("≈ 137 Diamond profit") and how many times its start the end is worth ("×2.9"). The **Chains** tab of the **Opportunities** dialog (after Round trips) finds them without input: it scans the currencies players hold (diamonds, emeralds, coins, bank notes, tickets, certificates, netherite) at budgets of 1 to 64 diamonds' worth, in background workers, behind a progress bar, and lists those gaining at least 2 diamonds, most profit first; Refresh scans again ([ADR-047](adr/047-trade-chains.md)).

### Bulk Buy / Need
A **need** is an item and how many of it (`{ item, amount }`, a plain item by display name, valuation name or Minecraft id such as `minecraft:oak_log`; an item with a seller's name, lore or enchantments by its exact `stack`). The **bulk buy planner** (the **Buy in bulk** button in the Buying field, before its ✕) turns a list of needs into a plan: the tradable offers of each item, cheapest per unit in the **reference currency** first, made as often as stock and whole lots allow. A lot can **overshoot** the need (a stack of 64 when 60 are missing); the **shortfall** is what no offer can supply. Plain items count in base units (1 Diamond block = 9 Diamond) and an unnamed shulker box of one item counts as its contents; a named, enchanted or lore-bearing stack is only ever itself, so a dirt named "Diamond" never fills a need for diamonds. The dialog only plans with offers **paid in currency** (core currencies, Admin or Community Currency), and with offers paid in goods only when nothing else sells the item ([ADR-041](adr/041-bulk-buy-planner.md)). When the search finds several items (an Elytra with and without Mending), the dialog starts with a chip per **variant** to pick from.

### Sell in Bulk / Leftover
"I have N of X: where do I get the most for it?" The **Sell in bulk** button in the Paying field (what you hand over) plans selling an amount of the item: the trades that take exactly that item (the same identity rules as buying) and pay the **payout currency** you pick ("Get paid in", the currency most buyers pay in by default), best paying per unit first, exactly (or, with "Any currency", compared at the exchange rates, ≈), in whole trades within what each shop can still pay (its stock, shared by its trades that pay the same, ADR-038 full chests left out, admin shops unlimited). A trade takes its whole lot, so the plan never sells more than you have; what no buyer takes is the **leftover** ("No buyer for 12 left"). Add to cart puts the sales in the cart for the route ([ADR-041](adr/041-bulk-buy-planner.md)).

### Reference Currency
The one currency the bulk planner compares offers in: each offer's cost (or, when selling, its payout) is converted at the exchange rates. The conversion is firm for the currency itself and between currencies with a tight emerald rate (ADR-037), and an estimate (≈) through a composed rate or emerald values otherwise.

### Cheaper Cart / Swap
The cart's offer of the same items for less. The cart's lines become needs (per item, `quantity × resultAmount` in base units) and the bulk buy planner plans them together; a **swap** replaces an item's cart lines with its plan when that saves at least 5 % and at least one unit of the reference currency (the currency most of the cart pays in), or when some of its lines **can't be made in full** (gone, sold out, full chest or too little stock) and the plan gets more. Only offers paid in currency are suggested, unless nobody sells the item for currency; sales in the cart are left out. Shown as one line on the Cart tab ("Save 40 % on 1 item"), with Review (a row per item), Swap and Undo ([ADR-041](adr/041-bulk-buy-planner.md)).

## Economic Concepts

### Deviation
The **Deal %**: how much a trade's price per unit differs from the market's reference price.
- **Negative deviation** (green): Good deal, below market price
- **Positive deviation** (red): Bad deal, above market price
- **No deviation data**: Gray, insufficient market data
- **Estimate** ("≈", italics): the offer's market (or its yardstick) has fewer independent shops than required; shown, but never counted as a deal or an alert

The reference is the **reasonable market price** (stock-weighted 20th percentile of offers, smoothed over 30 days via `/market-prices`, [ADR-069](adr/069-reasonable-market-prices.md)) of the same item paid in the same currency, nudged towards the **price graph** when that market has few shops. When another currency is clearly cheaper for the item, that currency is the **yardstick** instead ([ADR-037](adr/037-price-index.md)).

### Price Graph
One weighted least-squares fit over every in-stock market (a Country-Product-Dummy regression with a random effect per market): every item gets a value and every market a **reference price**, its own stock-weighted reasonable price (smoothed over 30 days, [ADR-069](adr/069-reasonable-market-prices.md)) nudged towards the rest of the economy by shops / (shops + 0.2). With many shops a market keeps its own price; a market with one shop mostly keeps its shop's price; the graph fills in what the shops don't show ([ADR-037](adr/037-price-index.md)).

### Yardstick (currency)
The currency an offer's Deal % is measured against. Normally the offer's own currency. When the item's market in another currency is at least ×1.5 cheaper in cash (converted at the exchange rate; only currencies with a tight rate: Emerald, Diamond, Bb coin), that market is the yardstick, so "64 golden carrots for 1 Diamond" shows +389% because emerald shops sell carrots for about 0.5 em each. It works both ways (paper is cheaper in diamond shops). The deal tooltip then says which currency is cheaper for the item ([ADR-037](adr/037-price-index.md)).

### Core Blocks / Core Currencies
The base value items used for price comparison (`public/core_currencies.json`):
- Netherite Ingot
- Diamond Block
- Diamond
- Emerald Block
- Gold Block
- Iron Block

### Item Value
The calculated worth of an item in emerald-equivalent units, derived through:
1. **Base units**: blocks that craft back into their base count as that base (1 Diamond block = 9 Diamond); one-way recipes such as quartz blocks stay separate
2. **Phase 1 — Direct trades**: trades where one side is a currency (emerald, or a currency valued by the currency graph)
3. **Phase 2 — Transitive derivation**: iteratively using known item values as intermediaries

Only in-stock trades count (ADR-019).

### Currency Graph
Exchange rates between currencies (ADR-019): the core currencies plus any item used to pay for at least 5 different goods at 3 or more independent shops (coins, certificates), and the server's and community's own currencies once they pay at 3 or more. Buy and Sell come from the direct market between two currencies when it is trusted; otherwise they are composed through other currencies (buy along buy rates, sell along sell rates). Sell is never above Buy: a crossed market shows the mid rate.

Used by `buildCurrencyGraph()` for the exchange rates dialog (its calculator), to value currencies in emeralds for flips, and to compare the Deal % across currencies (see **Yardstick**).

### Trusted Value
A price value with high confidence, derived from independent shops with sufficient data points. For core currencies, requires ≥3 independent shops (>16 blocks apart, different owners). Values can come from direct trades, block conversions (ingot × 9), or transitive derivation through known intermediaries.

## Navigation Concepts

### Route
The sequence of shop visits. Stops added as a flip or trade chain come first, in the order their trades must be done (the cart's **route order**, until "Shortest route" drops it); the rest is calculated using:
1. **Nearest Neighbor** algorithm for initial ordering
2. **2-opt optimization** to refine the path

### Route Stop
A point on the route. Types:
- `shop`: A cart item's shop location
- `portal`: A dimension crossing point (auto-inserted)

### Completed Stop (Bought)
A shop ticked off on the route: the player stood at it for 5 seconds (on the site or in the game mod), or ticked it off by its dot or map marker. Ticked off means bought: the stop leaves the cart on every device, with an Undo toast on the site ([ADR-050](adr/050-route-modes.md)).

### Current Stop
The next shop the user should visit (first non-completed stop).

### Navigation Mode
How the map behaves during live navigation:
- `follow`: Map auto-centers on player position
- `manual`: User controls map position

### Auto-Advance
Automatic completion of a stop once the player has stood within **4 blocks** of its shop for **5 seconds** during live navigation (`ARRIVAL_DISTANCE`, `ARRIVAL_DWELL_MS`, ADR-050); walking past doesn't count. The game mod does the same.

### Live Navigation
Real-time tracking mode that follows the player's position from the player feed and updates the route display. It shows in the **Route** view, a tab under the search that is there only while navigating: the route on a map as wide as the trade table. Leaving the view (another tab or Back; Escape never leaves a view) keeps navigating, so stops still tick off on arrival; **End route** (or the cart's Stop) ends it and the tab goes ([ADR-058](adr/058-views-over-one-search.md)).

### Player Feed / Player Stream
The live player positions, one feed per page shared by the shop map and live navigation (`src/map/player-feed.ts`). It listens to the players Worker's `/stream` (Server-Sent Events: a snapshot whenever players move) and falls back to polling every `squaremap.playerRefreshMs` when the stream is unavailable ([ADR-027](adr/027-player-positions-stream.md)).

### View World
The world (Overworld, Nether, End) the navigation map shows. In `auto` mode it follows the player through portals; in `manual` mode the user picked it with the world toggle. Both are kept in localStorage and restored at startup.

## UI Concepts

### Cart
A collection of trades the user wants to complete, with quantities for each.

### Shopping List
Aggregated view of cart contents:
- **Costs**: Total items needed across all cart trades
- **Gains**: Total items received across all cart trades

### Timeline
Visual representation of the route with stops showing:
- Completion: a dot (○) to tick the stop off as bought, which takes it out of the cart
- Coordinates (Overworld and Nether equivalent)
- Trade details
- **Sold out**: the stop's shop has none of the item left (gone, no stock or a full chest) in the current shop data; the stop stays, marked, on the Route tab and the route map ([ADR-050](adr/050-route-modes.md))

### Exchange Rates Dialog
The exchange rates dialog (header button with a scale; until 2026-12 it also had a Flips tab, now the **Opportunities** dialog) is a calculator: "[1] [Diamond ▾] is worth" (Diamond by default, the last amount and currency kept while the page is open), **Buying** or **Selling**, and under it every other currency, blocks people pay with included, with one number each: what that amount is worth in it. **Buying** is what shops ask for the amount (you pay it), **Selling** what shops pay for it (you get it), whichever way the shops list the trade: 1 Netherite ingot is worth 144 Diamond buying and 72 selling. The core currencies come first, the server's own (coins, certificates) under a divider, each group most valuable first, rows without shops on that side ("—", muted) last. A value below 1 is turned round ("1 per 72 Diamond": 72 of the source for 1) or read as ½, ⅓, ⅔, ¼ or ¾; a rate that goes through other currencies is an estimate (≈, in italics, explained in its tooltip). Tapping a row makes its currency the source, keeping the amount. The rates come from the currency graph (`valuation/rate-calculator.ts`, ADR-019).

### Results Map
The **Map** view (its tab under the search): the current results on the map, one dot per shop (not per trade), white for a player's shop and black for an admin shop, with the **Nearby** circle while that filter is on. A title names the search and the shop count; shops too close to tell apart share one dot with their count until you zoom in. It shows one world at a time and switches with a button; clicking a dot lists the shop's matching trades with a + for the cart. Clicking a trade row opens the Map view on that row's shop, selected and zoomed in on its neighbourhood, in its world; the Trades tab or Back return to the trades (a view has no ✕, and Escape never leaves a view). A route stop, a flip or a plan's shop opens the same Map view on that shop, and Back returns to where it was opened ([ADR-043](adr/043-nearby-and-results-map.md), [ADR-058](adr/058-views-over-one-search.md)).

### Map Layers
What the **Map** view shows, each turned on or off apart in its **Layers** menu (top right on the map) and remembered on the device: **Players**, **Player shops** and **Admin shops** (the search's shops, apart), **Collectables** and **Art**. Collectables and Art show what their view shows for the search, with a choice of where: **In shops** (each item at the search's shops that trade it), **Placed** (where players placed it) or **All** (both), each drawn as itself; pressing one shows it in its view. At first Players and Shops are on ([ADR-058](adr/058-views-over-one-search.md) §2a).

### View / View Tab
One way to show the search's results, chosen with the tabs under the search: **Trades** (the table), **Art** (the map art pictures: the Map Art view), **Collectables** (the server's own items) and **Map** (their shops), and **Route** while navigating. The search fields, pills and header tools stay whichever view shows; the address names it (`#map-art`, `#collectables`, `#map`, `#route`). While the search narrows, each tab counts what its view shows ([ADR-058](adr/058-views-over-one-search.md)).

### In Shops / Placed / All
The filter of the Map Art and Collectables views, under the search, which filters them like the trades (text, categories, biomes, everything): where the items are. **In shops**: what the search's trades sell (collectables also what they take, when the search names nothing to buy or names the item). **All** ("Also unsold" until 2026-12), the default: also every item players saw that no shop sells now, when the search's Buying text, category and biome name it; everything without a search. **Placed**: those of All that players' game mods saw placed in the world (an item in an item frame or display, a picture on a wall). The Map tab shows them where they are through its **Map Layers**, not through this filter. A Paying text, a shop, Nearby, a price change or a filter on the trades only shops can answer, so then All can't be chosen and Placed shows only what those shops sell. Each option shows its count ([ADR-058](adr/058-views-over-one-search.md)).

### Squaremap
The web-based live map of the Minecraft server (`squaremap.baseUrl` in `config.json`). Used for:
- Tile images, loaded directly by the browser (see [ADR-009](adr/009-tile-caching-strategy.md))
- The live player list (proxied by the players Worker, which adds CORS headers)

### Tile
A square 512×512 px map image at a specific zoom and coordinate. URL: `{baseUrl}/tiles/minecraft_{world}/{zoom}/{x}_{z}.png`. At zoom 8 one pixel is one block; each lower zoom doubles the area.

### Virtual List
Performance optimization that only renders the trade rows in and around the viewport; padding stands in for the rest (`src/rendering/virtual-list.ts`, ADR-007).

### Favorites / Watchlist
A user-curated list of items they want to track. Each favorite has an **alert** bell, on unless turned off. The ★ in a trade row watches its item, or stops watching it, at once; the ⭐ button next to the cart opens the list, where items can also be added by name and renamed. Its badge counts the watched items; alerts announce price drops.

### Price Alert
A message that the cheapest offer of a watched item got at least 5 % cheaper in one currency, e.g. "Elytra dropped 15% from 13 to 11 Diamond at Sky Shop". It compares with the item's **reference price** per currency, the lowest cheapest price seen: the first price seen only sets it, and a dearer price replaces it only after a day without the lower one, so a sell-out and restock does not alert again. Shown as a toast, and as a system notification while the tab is hidden if the user enabled them. Alerts only arrive while a tab is open ([ADR-035](adr/035-watchlist-drop-alerts.md), [ADR-030](adr/030-watchlist-alerts.md)).

### Cart Link
A link that carries a cart in the URL fragment (`#cart=1z.…`): trade keys, quantities and an optional title, compressed. Opening it never changes the cart without asking: a dialog shows which trades are unchanged, changed or no longer sold, then offers Import, Replace or Add ([ADR-031](adr/031-share-links.md)).

### Price History
The median, minimum, offers and independent shops per (item, currency) pair over time, recorded hourly and shown as a 30-day chart in the trade details ([ADR-029](adr/029-price-history.md)).

### Price Trend
How a pair's **cheapest price** moved over a window: the cheapest price now against the one that held at the window's start, in percent; below 3 % either way it is *steady*. The cheapest price is what a buyer pays, so a dear shop closing is no drop (the market median, used for the deal %, would have moved). The trade rows show the last hour's change (the latest hourly snapshot against the one before) as a **trend arrow** with the percentage after the item name (▼12% cheaper, green; ▲4% dearer, red), only on the offers at the pair's cheapest price and only for pairs that really moved, or the change over the **price change filter**'s window while it is on; it opens the trade details, which show the same 1-hour change and the 24-hour and 7-day changes (▶ steady), the same values `/trends` sends for those windows. Pairs without enough history get none ([ADR-029](adr/029-price-history.md)).

### Toast
A short message in the corner of the page (`showToast()`), optionally with an action button such as **Reload** or **Show**; announced to screen readers through a live region.

### Lens
A built-in item category (Map Art, Redstone, Gear, …) that narrows one side of the search: on Buying it keeps trades whose received item is in the lens, on Paying trades that ask for one. Lenses match on vanilla item IDs, may overlap, and count a shulker box by its contents; **Map Art** also takes bundles the seller named, which are map art sets, **Admin Currency** and **Community Currency** take the named currencies (certificates, Bank-O'-Notes, coins) by type and name: issued by the server or by players, **Collectables** matches the server's own items by the same contract as the Collectables view (`serverItemReasons`, without shulker boxes), and **Rarities** matches vanilla rarities while leaving out collectables. A lens collects a set that typing one word can't find. The UI calls them *categories* ([ADR-023](adr/023-search-lenses-and-scopes.md)).

### Biome
Where an item comes from (Jungle, Ocean, Deep Dark, …): a second way to narrow one side of the search, next to the lens and intersecting with it (Food + Ocean is fish). A biome holds only what you collect there, its blocks, plants and mob drops, not what is crafted from them, and matches on vanilla item IDs like a lens ([ADR-023](adr/023-search-lenses-and-scopes.md)).

### Search Scope
Everything besides the typed text that narrows the results: a **lens** and a **biome** per side (what), categories left out of Buying (**excluded categories**, "not Map Art"), a **shop or owner** (who, including the admin shops as a group), **Nearby** (where) and **trade filters** such as Deals or Best per item, plus the **price change filter** (how). Picked from a search field's menu, shown as pills under the fields, and kept in the URL.

### Exclusion
A search term with a leading `-` (`sword -netherite`, `-"map art"`): it leaves out the trades it would match in its field, the received item in Buying and the cost items in Paying. A field with only exclusions keeps everything else; a lone `-` is ignored ([ADR-042](adr/042-exclusions-and-hidden-shops.md)).

### Excluded Category
A **lens** ticked under *Exclude categories ›* in the Buying menu: trades whose received item is in it are left out. Shown as a "not Map Art" pill and kept in the URL (`?notlens=mapart`) ([ADR-042](adr/042-exclusions-and-hidden-shops.md)).

### Hidden Shop
A shop (by its place) or an owner (all their shops, the admin shops included) a player hid from the row menu because they don't trust it. Hidden trades are left out of the results, the menu counts, the watchlist price alerts, the Opportunities dialog (bargains, round trips, chains), bulk buy and sell plans and the cheaper cart's suggestions, but not out of the prices or the Deal %, and the cart and route keep what was added; picking that shop or owner in the shop filter still shows them. Kept in localStorage on this device, listed under *Hidden shops & owners ›* in the Buying menu to show them again ([ADR-042](adr/042-exclusions-and-hidden-shops.md)).

### New Trades
Trades in stock that appeared in the last 24 hours, marked 🆕 in the rows and listed by the "New (24 h)" filter. The history Worker's `/new-trades` provides them, the same on every device and after a reload: the hourly snapshot job records when each trade (by its **trade key**) was first seen; a trade back after being gone for 24 hours or more counts as new again, and the trades of the first run are a **baseline** that is never new. Trades a refresh adds during the visit are new at once; without a history Worker, or while it fails, those are the only new trades ([ADR-034](adr/034-new-trades-24h.md)).

### Price Change Filter
A filter in the Buying menu (*Price change ›*) that keeps the offers at a pair's cheapest price when that price moved at least 3 % one way over a chosen window: **dropped** or **rose**, over the last hour, 24 hours or 7 days. Its pill reads "Cheapest ▼ 24 h", the URL `change=drop-24h`. While it is on, the trend arrows in the rows show the change over that window. The changes come from the history Worker's `/trends`; a window the price history is too young for is greyed out in the menu with the time it opens ("from tomorrow 06:00"), and a shared link to it says when it becomes available ([ADR-023](adr/023-search-lenses-and-scopes.md)).

### Nearby
A filter in the Buying menu (*Nearby ›*) that keeps the shops within 250, 500, 1k, 2k or 5k overworld blocks of the **distance origin**: spawn, or **me**. Its pill reads "within 1k of me", the URL `near=me-1000` ([ADR-043](adr/043-nearby-and-results-map.md)).

### Me / Distance Origin
The point the Dist column and the distance sort measure from: spawn (0, 0), or while Nearby measures from "me" the live position of the player named for live navigation (the Route tab's name, which the Nearby menu can also set). When that player is offline it is where they were last seen (kept across visits), and without that spawn; the pill ("1k of me (offline)", "1k of spawn") and the tooltips say which. Nether coordinates count ×8. The End is never an origin: in the End "me" is where the player was last seen in the overworld or the Nether ("1k of me (in the End)"); End shops are never nearby and their Dist is from the End's own 0, 0.

### Snapshot
The hourly record the history snapshot job writes to the history Worker's database: the price medians per pair and when each trade was first seen ([ADR-029](adr/029-price-history.md), [ADR-034](adr/034-new-trades-24h.md)). The browser keeps none: the daily deals dashboard's local snapshots are gone.

### Player Interpolation
Smooth marker movement between polled player positions using velocity extrapolation. Avoids jerky jumps by blending corrections over a correction phase before switching to pure extrapolation.

## Technical Concepts

### Filter Result
The output of search/filter operations:
```typescript
interface FilterResult {
    trade: Trade;
    matchResult: boolean;  // Name matches "want" search
    matchCost: boolean;    // Cost matches "give" search
    displayName?: string;  // Modified name for mapping
    displayAmount?: number;// Modified amount for bundles
    resultEnchantMatches?: string[]; // Enchantments the "want" search named
    costEnchantMatches?: string[];   // Enchantments the "give" search named
}
```

### Mapping Rule
A transformation applied to trade display:
- Resolves shulker boxes to contents
- Converts bundles to component items
- Renames custom server items (`trade_conversions.json`), matching on type, exact name and exact enchantment levels

### Item Facts
What an item's lore says about itself (`src/item-facts.ts`): the area a protection block covers (`32x32`, `Chunk`) and whether it only works in the Nether. Shown as a badge next to the name and matched by search (`32x32`, `nether`). Enchantments that only make an item glow (Lure on a protection block) are cosmetic: they are shown as "Glint effect" and do not split price keys.

### Enchantment Badge
The real enchantments of an item, listed after its name in the trade table, abbreviated ("Mending · Unb III", full list in the tooltip) and matched by both searches ("mending", "unbreaking 3" (that exact level), "elytra mending"; `src/enchantments.ts`, `src/search/enchant-match.ts`). The item details write them the same way ("Fire Aspect II"). Only gear and enchanted books count: an enchantment on an item that cannot be enchanted (Loyalty X on a BB Coin, Efficiency I on a Playtime Certificate) is just a glint and stays in the details. Enchanted books have none in the shop data, so they show no badge.

### Trade Key
A unique identifier for a trade (`getTradeKey()`, `src/trade-key.ts`): `x,y,z,world,result,cost`, followed by the amounts and a hash of lore and enchantments when known, e.g. `100,64,-200,overworld,Diamond,Shulker box|3:1#k2x9f1`. Used by the cart, navigation progress, alerts, cart links and the new trades of the history Worker (a change needs a `HISTORY_MODEL_VERSION` bump).

### Stored Copy
The last shop data the service worker kept (Cache Storage `pvc-data-v1`, header `X-PVC-Stored-At`). The app opens with it at once and refreshes; when the network fails it shows "Offline · shop data from …". The daily-deals dashboard is gone; opened cart links wait for that refresh ([ADR-026](adr/026-progressive-web-app.md)).

### RUM (Real-User Monitoring)
Anonymous performance and error reports from real page views (`src/telemetry/`, [ADR-028](adr/028-real-user-monitoring.md)). Off with Do Not Track or Global Privacy Control.

### Core Web Vitals
The page load and responsiveness measurements RUM reports: LCP, INP, CLS, plus FCP and TTFB (measured with `web-vitals`).

### Beacon
The one report a page view sends (`navigator.sendBeacon` to the telemetry Worker's `/collect`) when the page is hidden. It holds no URL, names, search, cart or identifier.

### Sampled View
A page view picked at random (25 %) to report Core Web Vitals. Errors are reported on every view, sampled or not.

### Leaflet Coordinates
Leaflet uses `[latitude, longitude]` (y, x) format, while Minecraft uses `(x, z)`. Conversion functions handle this mapping.

### Sync Account
The cart, route, collected stops, watchlist, hidden shops and player name a player keeps the same on their devices (ADR-045). It has no name, email or password: only its devices know it.

### Device / Device Token
A browser or the game mod in a sync account. Each holds its own token (`<account id>.<secret>`), its only credential; removing the device ends the token.

### Pairing Code
Eight characters (`ABCD-EFGH`) a synced device shows so another one can join: typed in Sync, opened as a `#pair=` link, or entered in the game as `/pvctrades pair`. It works once, for five minutes, and an account has one at a time. The Sync dialog says when it ends: a device was added with it, or it expired (New code makes another; ADR-068). Joining replaces what the new device held. Claims are limited to 10 a minute per network (an IPv4 address or an IPv6 /64), and wrong codes from everyone together to 1,000 per 5 minutes (ADR-045).

### Game Mod
The PVC Trades client mod (Fabric, its own repository): a synced device that shows the route in the game, ticks off stops on arrival and reports the player's position (presence). It builds against `docs/sync-protocol.md`.

### Presence
The position the game mod reports, up to four times a second while moving and every 5 s while standing still, while a web page is open, with how the player travels, their speed and the shop they look at. Relayed to the other devices, never stored; the page uses it over the map server's position for live navigation and Nearby, for 15 s after the last one or until a `gone` presence says the player left the server.

### Baseline (sync)
What a store held when it last matched the sync account. Only the difference from it is sent, so a device never deletes what it can't show, such as a synced cart trade it can't find.

### Contract
A message, document, constant or algorithm another program (a Worker, the game mod) relies on; lives in `src/contracts`, its JSON Schema, constants and vectors in `docs/contracts` (ADR-051).

## Abbreviations

| Abbrev | Meaning |
|--------|---------|
| OW | Overworld |
| N | Nether |
| E | The End |
| Dev | Deviation (price difference) |
| Amt | Amount |
| Qty | Quantity |
| Nav | Navigation |
| TSP | Traveling Salesman Problem (route optimization) |
