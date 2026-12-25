# ADR-048: Server shops reported from the game

## Status
**Implemented** - 2026-12

## Context

The admin shops come from the community mapper, fetched once a week (ADR-024).
The mapper doesn't know every server shopkeeper: on 2026-12-10 a player stood at
"Megatron" (−356, 99, 54), a spawn villager that trades inactivity tickets for
playtime certificates, and no shop within 40 blocks was in the feed, admin or
player. The website can't see inside the game, but the game mod can: a
shopkeeper's trade window holds every offer exactly as the server sends it
(items, amounts, custom names, lore, enchantments), and the client knows the
shopkeeper's name tag, block and world.

The players asked for such a shop to be added for everyone, as an admin shop,
and counted in the prices like the mapper's.

## Decision

### 1. The mod offers to add a shop the website doesn't list

When the player right-clicks an entity with a name tag and its trade window
opens within 3 seconds, the mod compares the shopkeeper's block with the shops
of the shop deals (ADR-046, player and admin shops). When none is within a
block (two in height), the window gets an **Add to PVC Trades** button. Pressing
it reports every offer the window shows; nothing is sent without it. A shop
that is listed gets no button, so a player shop is never reported as an admin
shop from a stocked shop's window.

### 2. `POST /shops` of the sync Worker, game mods only

The report is the body of `POST /shops` (docs/sync-protocol.md,
`ReportedShopSchema` in `src/contracts/reported-shops.ts`): the name tag, the block,
the world (`overworld`, `the_nether`, `the_end`) and 1–64 trades of 1–2 costs
and a result, each item written as the shop feed writes items (`type`, `name`,
`lore`, `enchant`, `amount`), the body within the sync Worker's 16 kB (the mod
sends fewer trades rather than be refused). The sync Worker takes reports only
with the token of a device of kind `mod` (403 `mod-only` for a browser's), at
most 10 a minute per account **and** per network (an IPv4 address or an IPv6
/64, ADR-045 section 7; the existing rate
limiter), and refuses an invalid shop whole (400).

A device says its own kind when it registers, and accounts are free, so the
token keeps browsers out but proves no game: anyone who reads the protocol can
report a shop. So only **trusted accounts** publish: the `TRUSTED_SHOP_REPORTERS`
secret of the sync Worker lists their account ids (the part of a token before
the dot), comma-separated. Anyone else's report is answered 202
`{ "status": "pending" }` and kept apart: never published, unable to push out
or replace a published shop, at most 50 (the newest stay) and dropped after
30 days. When its account is added to the secret, its pending reports are
published with the next report. With few players, a list the owner keeps is
the whole defence; proving a Minecraft account (Mojang's session server) or
checking the reporter stood at the shop (the map server's player list) can let
others publish later.

### 3. One Durable Object keeps them, KV publishes them

A singleton Durable Object, `ShopReports` (`workers/sync/shop-reports.ts`),
keeps the list in its SQLite, so reports from anywhere change it one at a time
and none is lost: at most 200 shops, one per place, each with the time it was
last reported. A report replaces the one at its place; a repeat of an unchanged
report changes nothing; a shop nobody reported for 90 days is dropped (the
shopkeeper may be gone).

The object publishes the list to the shops Worker's KV namespace, one key
(`reported-admin-shops`), at most every 5 minutes: a report within 5 minutes
of the last write sets an alarm that publishes everything that came in since.
That is at most 288 writes a day, within the Free plan's 1,000 whatever the
reports. A failed write (quota, outage) is tried again 5 minutes later; the
report already answered 204.

### 4. Merged into the admin shops by the shops Worker

The shops Worker reads the key at most once a minute (`workers/shops/reported-shops.ts`)
and merges the reports into the mapper's admin shops before appending them to
the feed:

- **At a place the mapper knows** (within a block, two in height), a report
  only **adds** the trades the mapper lacks. The mapper's trades stay exactly as
  they are, so their trade keys, the carts holding them and their price history
  stay the same, and a false report can't remove or replace a real admin trade.
  The mapper's shop name stays.
- **At a new place** the report becomes an admin shop: owner `Server Admins`,
  the feed's world names, the admin stock placeholder (unlimited, ADR-024).
- A reported shop **at the place of a player shop** is left out: the mod can't
  tell a server shopkeeper from a player's, and an unstocked player shop isn't
  in the shop deals the mod checks. Since 2026-12-25 the page's pipeline does
  this (`src/data-loader/reported-shop-places.ts`, so the snapshot and the
  shop deals too), not the shops Worker: the Worker appends the admin shops to
  the map server's list as text, never parsing it. Parsing and writing back the
  list (about 2 MB) took about 100 ms of CPU, ten times the Free plan's 10 ms,
  and the Worker answered 503 ("exceeded CPU") until fixed. Its `ETag` is a hash
  of the upstream's own validator and the admin shops, not of the 2 MB body.

Merged and added shops carry `reportedAt` (ms) for a later "seen in the game"
mark; the app ignores it today. Everything else about admin shops is unchanged:
they count in the prices as one independent shop (ADR-024, section 3).

### 6. The mod points out shopkeepers the website doesn't list (2026-12)

The button only helps a player who opens the right shopkeeper, and server
shops the mapper missed kept going unnoticed. So the mod points them out: a
mob without AI (as the Shopkeepers plugin's are; natural mobs and pets always
have AI, and a shopkeeper may show no name tag, such as a spider at spawn),
within the deals distance, where no shop the website knows stands, gets a
black square over its head: the route marker's square, in a colour no world
has, so it never reads as a stop. Like the route marker it shows through
walls: low shopkeepers behind counters were missed by a line of sight, and a
shop hidden in a building is one to find (shop places are public on the
website anyway). It shows only where the button
would (paired, on the trade server, the shop deals in) and has its own
setting.

"Shops the website knows" must include the player shops with nothing to
sell: 183 named player shops had no stock (2026-12-23), and in the game they
look exactly like the server's. So the shop deals carry their places in the
optional `closed` list (`docs/shop-deals.md`): about 15 kB more in a document
the mod already fetches every 10 minutes, no extra request. The button uses the
same list, so it no longer offers to report an empty player shop, which the
shops Worker would leave out anyway. Villagers named "Lobotomite" (the
server's villager optimisation freezes them) are no shop and are left out;
a shop the player reported stops being pointed out at once. The button follows
the same rule, and names a shopkeeper without a name tag by its trade window's
title. `/pvctrades shopkeepers` says why each mob around is marked or not.

### 7. The mod updates a listed server shop whose trades changed (2026-12)

Once a server shop was listed, the button never showed again: its price
changes and new trades never reached the website, and a shop reported from
the game was dropped after 90 days because nobody could report it again. So
the trade window of a listed admin shop whose trades differ from the shop
deals' gets **Update on PVC Trades**, which sends the same `POST /shops`.
Nothing changes in the Workers: a report at a reported shop's place replaces
it and starts its 90 days again, and at a place the mapper knows it still
only adds the trades the mapper lacks (section 4), so the mapper's trades
stay protected. The mod compares loosely, as the website renames some items
(the mapping rules): the same amounts given and paid, and the same item type
unless the window's item has a custom name.

### 5. Threat model: trusted accounts are moderators (2026-12)

A trusted account is a **moderator the owner chose, not proof of a real
game**. A device says its own kind, so anyone holding a trusted account's
token (the mod's `config/pvctrades.json`, a paired browser's localStorage)
can publish with any HTTP client, and a moderator who turns bad is the same
case as a stolen token. What such an account can do:

- add admin shops at new places, and admin trades at the mapper's places;
  these count in the prices as one more independent shop per item (ADR-024),
  so they move a median most where few shops sell the item;
- publish map art, arrange or remove larger pictures and group maps (ADR-049
  section 16 rolls those back).

It can't change or remove the mapper's trades, touch player shops, or read
other accounts. Reports from accounts not trusted are never published. What
remains is detection and rollback: the rows keep who last reported them
(`account` in the map art tables, `map_group_log` for every group change,
the `reporter` table of the `ShopReports` object for each stored shop); the
Workers Logs are sampled and not an audit trail.

**Rolling back an account's shops** (2026-12: the object keeps who reported
each shop and publishes only those of accounts still trusted):

1. Untrust it: `cd workers/sync && npx wrangler secret put TRUSTED_SHOP_REPORTERS`
   with the list without it. That alone unpublishes its shops: the new
   Worker version starts the `ShopReports` object again with the new list,
   and the object, at the next report from anyone or at its daily check
   (an alarm it keeps after each publish), notices that an account that
   reported stored shops left the list and writes the published key again
   without them (within 5 minutes of its last write; the shops Worker reads
   it within a minute). Its later reports stay pending, never published,
   dropped after 30 days. If its token was stolen, also remove that device
   in Sync (or delete the account). Putting the account back publishes its
   shops again the same way.
2. Its shops stay in the object's list (so trusting it again restores them)
   until nobody reports them for 90 days; a trusted account's report of the
   same place takes the shop over. To take them off at once instead of
   within a day, edit the published key by hand: find them by place and
   `reportedAt`
   (`npx wrangler kv key get reported-admin-shops --namespace-id 6bf8acafe0614d5699a8d963eb005be2 --remote`)
   and write the list back without them (`kv key put`); the object's next
   write leaves them out too.
3. Shops stored before reporters were kept (reported 2026-12-10 until the
   reporter change was deployed, none recorded) can't be picked by account.
   So they live shorter: 14 days after their last report instead of 90
   (`UNATTRIBUTED_TTL_MS`), then the object drops them at its next report
   or daily check and writes the published key without them; no step for
   the owner. A trusted account's report of the same place in the meantime
   records it as the reporter, and the shop then lives and rolls back like
   any other. The mod offers **Add to PVC Trades** only for shops the
   website doesn't list, so in practice such a shop leaves the website
   after its 14 days and a trusted player adds it again with the button the
   next time they open its window. Only the reported shops' key
   (`reported-admin-shops`) changes: the mapper's admin shops are another
   key (`admin-shops`, `workers/shops/admin-shops.ts`) the object never
   writes, so they can't be dropped. If the object has slept since before
   the reporter change (no report since, so no daily check armed), this
   happens at the next report from anyone; until then nothing about the
   list changes either.

## Alternatives

- **Personal shops, synced only to the player's own devices**: no risk from a
  wrong report, but every player would have to add the same shops, and the
  prices would miss them.
- **Letting the game decide a mapper shop's trades** (remove what the window
  didn't show): fresher, but anyone could wipe a real admin shop. The mapper
  refreshes weekly, which removes its own stale trades.
- **Read, change and write the KV key in the Worker**: KV is eventually
  consistent, so two reports a minute apart from different places could lose
  one, and every report would be a write.
- **Reporting every shopkeeper automatically**: more coverage, but sends trades
  of shops that are already listed, and a player never knows what was sent.

## Consequences

- An admin shop can appear without the mapper: the website lists a reported
  shop within about 5 minutes (the publishing interval, KV's propagation, the
  Worker's one-minute read and the edge's 15 s).
- Only trusted accounts add admin shops and admin trades, and never change or
  remove the mapper's. A new player's reports wait until the owner adds their
  account id: `cd workers/sync && npx wrangler secret put TRUSTED_SHOP_REPORTERS`
  (the whole list), which starts a new version of the Worker. A wrong shop goes
  when nobody reports it for 90 days (14 for one stored before reporters were
  kept, section 5), when its reporter is taken off the list (section 5), or by
  editing the KV key.
- The sync Worker binds the shops Worker's KV namespace (`ADMIN_SHOPS_KV` in
  both `wrangler.toml`s) and has a third Durable Object class (migration `v2`).
  The dev server and the tests keep both in memory
  (`tests/helpers/sync-worker-stub.ts`); the local app reads
  `public/data.json`, so reported shops don't show there.