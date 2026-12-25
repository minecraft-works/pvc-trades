# ADR-057: Collectables, and Item Textures Read from the Game's Jar

## Status
**Implemented** - 2026-12

## Context

The shops trade many of the server's own items: certificates and coins,
vouchers, gear sets with names and lore, mob eggs from the server's plugin,
claim blocks, joke items such as Nerchius Poop. Players collect them, many
are rarely or never for sale, and the trade table shows them as one row
among 7k, as a name without a picture.

The page had no item pictures at all. The textures are Mojang's: the repository
must not carry them. Mojang has no site serving single textures, the
Minecraft Wiki refuses requests from other sites (403), and copies such as
mcasset.cloud are unofficial. Mojang's launcher downloads the client jar
from `piston-data.mojang.com`, which answers with `Access-Control-Allow-Origin: *`
and supports byte ranges.

## Decision

### 1. A Collectables page at `#collectables`

(Since ADR-058 it is the Collectables view: a tab under the search, in place
of the trade table, that follows the search; its own search field and ✕ are
gone, the header's Buying field finds collectables by name and lore.)

A page over the trades, opened by its header button (turned on after the
first data load by a small lazy chunk, `collectables-page-loader.ts`; the
page is a chunk of its own), as the Map Art page is (ADR-049). One tile per
collectable, like a museum's case (since 2026-12; rows in the trade table's
style before left two thirds of a wide screen empty and squeezed the lore
into a narrow column on a phone): in a grid as wide as the trade table (two
across on a phone), the item large and on show (a faint light behind it, a
soft shadow under it, no slot), as the inventory draws it, its name, its
lore (up to five lines, in the site's
muted text, with the colours its own `§` codes give it, `minecraft-text.ts`;
obfuscated letters scrambled) and its real enchantments on one line.
Nothing else: the picture and the lore are what make it interesting. One
quiet button, "N trades →", leaves the page for the item's trades (sold by,
or taken as payment by, the shops) in the trade table.
The rows are grouped by what the items are for: Armor & Wings, Claim Blocks,
Community Coins, Curiosities (renamed and glinting, nothing to read), GCU
Union (the numbered event collectibles and its coin), Playtime & AFK,
Rarities, Server Currency, Spawn Eggs, Vouchers & Rewards, Weapons & Tools,
by name, then Other (`collectable-groups.ts`: the first group in its rule
order that has an item wins; ADR-058 §2 says why it is no longer the Buying
menu's categories); a search
goes over names and lore; each group is in name order, numbers as numbers
(a menu also offered
most traded first until 2026-12: on a phone it crowded the bar, and a player
looks for an item by its name).

### 2. What a collectable is

A vanilla client can only rename an item, so an item is the server's when it
has what a player can't give it (`collectable-items.ts`): lore, an
enchantment on an item that can't be enchanted (a glint), a level above the
game's highest. A few items are rare by nature, plain as they are: there is
one dragon egg a world (`RARE_TYPES`), listed even when no shop trades
one and nobody saw one ("Not seen yet"). Shulker boxes, bundles,
maps (their own page) and written books are left out. The app's mapping rules
(`trade_conversions.json`) give some of them a type of their own
(`PLAYTIME_CERTIFICATE`); the page undoes that, so each is drawn and named
as the game has it. One collectable per type and name; a voucher's serial
number (`ID104`) is a variant, not a collectable of its own. Hidden shops
(ADR-042) are left out. What the game mod sees joins them (section 6).

### 3. Textures read from Mojang's jar, a few bytes at a time

`scripts/generate-item-textures.ts` reads the client jar of the server's
version once (cached in `node_modules/.cache`) and writes
`public/item-textures.json`: where each texture's local header starts in
the jar, its compressed size and method, and how each item type is drawn
(flat layers, or a block's top and sides as a cube), resolved through the
game's item and model files. It holds numbers and names only, no texture
(~80 kB, loaded only by the page).

The page asks Mojang for a texture's bytes alone (`Range`, a few hundred
bytes), inflates them in the browser (`DecompressionStream`) and keeps the
PNG as a `data:` URL, for the visit and in Cache Storage. Blocks are CSS 3D
cubes; the game's glint texture scrolls over enchanted items, masked to their
shape, as the game moves it in the inventory (Minecraft 26.2's
`TextureTransform.GLINT_TEXTURING`, read from the jar, at the default glint
speed: the glint spans 4 items on the 512 px items atlas and drifts 0.15
items a second right and 0.53 up, an 82.5 s loop; its 10 degree turn is left
out). It first moved a guess: 1 item a second left, 7 times too fast. The
repository and the site host no texture: each browser fetches
from Mojang, as the launcher does.

Mojang's CDN answers a range with the whole 40 MB file when its edge doesn't
hold the jar yet, and a browser may ask before a Range request. The page
aborts any answer that isn't 206 and takes the texture from mcasset.cloud
file by file instead. At most six requests at once, only for cards in view.

### 4. The plain game's look, no resource pack

Every item is drawn as the plain game draws it: a Playtime Certificate as
the enchanted book it is, a BB Coin as an end crystal. The community pack
pvc-plus gives some of the server's items textures of their own, but the
players this page is for don't use it, so it isn't read; a custom name is
white, or aqua on an enchanted item, as in the game.

### 5. CSP

`connect-src` gains `https://piston-data.mojang.com` and
`https://assets.mcasset.cloud`; the
textures are drawn from `data:` URLs, which `img-src` already allows.
`csp.test.ts` checks the hosts the index names.

### 6. Collectables the game mod sees

The shop data only has what shops trade. The game mod
(minecraft-works/pvc-trades-mod) adds the server's items it sees, as it adds
map art (ADR-049): `POST /collectables` to the sync Worker
(`workers/sync/collectables.ts`), kept in the history database (`collectable`,
`collectable_place`) and served by `GET /collectables` (history Worker,
cached ten minutes). The rules of section 2 are a contract
(`src/contracts/collectables.ts`, `SERVER_ITEM_RULES` in `constants.json`):
the mod sends only what they accept, and the Worker checks again. An item is
one per type, name, lore and enchantments (SHA-256 of them).

- **Item frames and item displays** send the item with where it hangs (the
  frame's block and world), also in private land or claims: a frame is how a
  player shows an item on purpose. A frame is sent again only more than 8
  blocks from the places known, as map art's are; each item keeps its 10
  newest. The page's tile has one quiet pin with the count of its places
  (since 2026-12 also for one) that shows them all on one map.
- **Rare blocks placed in the world** (`RARE_TYPES`: a dragon egg on its
  pedestal) send their type, without a name, lore or enchantments (a placed
  block keeps none), with the block's place, as a frame's: placed, the item
  is still where it can be seen. The mod looks for them only in the chunks
  around the player, a few times a minute, through the chunk sections'
  block palettes, so a world without one costs next to nothing.
- **The player's inventory, containers opened, trade windows** send the item
  without any place: nothing tells where anyone keeps their things.
- **What other players wear or hold** is never read.

Reports of trusted accounts publish; anyone else's wait (30 days, the newest
1,000), can't change a published item, and publish once their account is
trusted. The page merges the items into those the trades have (by type and
name, as section 2 groups them); one no shop trades shows "Seen in the game"
instead of its trades button. Its requests share map art's limiter and pacing
(30 a minute per account and network, 2.5 s apart): a mod sends each item
once a game session, so a few players cost tens of requests and a few hundred
D1 rows written a day, and the page's reads come from the edge cache.
## Alternatives

- **Commit the vanilla textures**: Mojang's assets in the repository and on the
  site.
- **Only mcasset.cloud or another copy**: simpler, but an unofficial host
  that can disappear or fall behind a version; kept as the fallback.
- **The game mod sends pictures of items**: needs the mod and a release, and
  every texture a player never saw stays empty; the mod can still add items
  nobody sells (section 6).
- **The whole jar, or its 3.5 MB directory, in the browser**: far more bytes
  than the textures of a page.
- **The pvc-plus resource pack's textures for the server's items**: tried,
  but it isn't the pack the players use, so the icons didn't match their game.

## Consequences

- A new Minecraft version needs `npx tsx scripts/generate-item-textures.ts <version>`;
  the jar's URL changes
  with its hash, so cached textures of the old version are never reused.
- Special models (chests, heads, shields, banners) and items the index can't
  draw show their first letter. So does every item when the hosts can't be
  reached.
- The first visit fetches a few dozen textures from Mojang (cached after).
- The rules of section 2 live in the contract: changing them changes the mod too
  (`.github/skills/contract-change/SKILL.md`).
