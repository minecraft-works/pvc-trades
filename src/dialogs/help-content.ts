/**
 * What the help dialog explains, as data: three tabs (the table, the search,
 * the keys) of groups of items, each a caption of a few words and a sample
 * drawn with the app's own classes (help-samples.ts). The longer story goes
 * in `more` (shown when the row is tapped, and its tooltip). A feature adds
 * its item to the group it belongs to.
 *
 * @module dialogs/help-content
 */

import { html } from 'lit-html';

import { NEARBY, PRICE_GRAPH } from '../constants/thresholds.js';
import { icon } from '../rendering/icons.js';
import { extraIcon } from '../rendering/icons-extra.js';
import { formatRadius } from '../search/nearby.js';
import { describePriceChange, type PriceChange, priceChangePillLabel } from '../search/price-change.js';
import { TRADE_FILTERS } from '../search/scope.js';
import { anyOf, cell, type HelpGroup, type HelpTab, keys, menuEntry, muted, pill, rowButton, typed } from './help-samples.js';

/** The search fields' bulk button icon, as in index.html */
const BULK_ICON = html`<svg class="icon" viewBox="0 0 16 16" aria-hidden="true"><path d="M8 2.5l5.5 2.75L8 8 2.5 5.25zM2.5 8L8 10.75 13.5 8M2.5 10.75L8 13.5l5.5-2.75"/></svg>`;

const DEALS_FILTER = TRADE_FILTERS.find(spec => spec.key === 'dealsOnly');
const FILTER_SHORTCUTS = TRADE_FILTERS.map((spec, index) => `Alt+${String(index + 1)} ${spec.label}`).join(', ');
const PRICE_DROP: PriceChange = { direction: 'down', window: '24h' };
const NEARBY_RADII = `${formatRadius(NEARBY.RADII[0])} to ${formatRadius(NEARBY.RADII.at(-1) ?? NEARBY.MAX_RADIUS)}`;
/** What the Deal % compares with; a mouse can also hover the % for its details (a tooltip, so not on a touch screen) */
const DEAL_MORE = `Against the going market price (weighted by stock and smoothed over 30 days) for the same currency; when another currency is at least ×${String(PRICE_GRAPH.MIN_SWITCH_GAP)} cheaper for it, against that one.`;
const SORT_MORE = 'a header to sort, again to reverse, once more to stop. The table starts with the best deals first.';
const NEARBY_MORE = `Only shops within ${NEARBY_RADII} blocks of spawn, or of you (type your player name there). Dist then measures from there too.`;
/** The menu of the header's cart and watchlist buttons (app/header-menu-setup.ts) */
const HEADER_MENU_MORE = {
    mouse: 'Right-click it (or Shift+F10 on it) to share it as a link or clear it.',
    touch: 'Long press it to share it as a link or clear it.',
} as const;

/** The sample row's item and cost names, as the table draws them */
const ITEM_NAME = html`<span class="name-text">Elytra</span><span class="item-enchants">Mending · Unb III</span><span class="info-icon">${icon('info')}</span>`;
const COST_NAME = html`<span class="name-text">Diamond block</span>`;

const SAMPLE_ROW: HelpGroup = {
    title: 'A row',
    layout: 'row',
    items: [
        { sample: rowButton('favorite-star', '★'), name: 'Star', caption: 'Watch', more: 'Watch the item: an alert when its price drops' },
        {
            heading: '# Item',
            sample: html`${cell('result-amt', '1')}${cell('result-name', ITEM_NAME)}`,
            name: '1 Elytra, Mending, Unbreaking III', caption: 'What you get',
            more: 'Per trade. Enchantments are abbreviated; the ones you searched for come first, in full.',
        },
        { heading: '# Cost', sample: html`${cell('cost-amt', '7')}${cell('cost-name', COST_NAME)}`, caption: 'What you pay', more: 'Per trade' },
        {
            heading: 'Deal', sample: cell('dev good-deal', '−40%'), caption: 'vs. usual price',
            more: { mouse: `${DEAL_MORE} Hover a % for details.`, touch: DEAL_MORE },
        },
        { heading: 'Stock', sample: cell('stock in-stock', '2'), caption: 'Left to buy' },
        {
            heading: 'Dist', sample: cell('coord distance', '636'), caption: 'Blocks away',
            more: 'Overworld blocks from spawn (0, 0), or from you while Nearby measures from you: \u201Cin game\u201D while the PVC Trades game mod reports you, \u201Clive\u201D from the map server. Nether coordinates count ×8; End shops from the End\'s 0, 0.',
        },
        { sample: rowButton('add-to-cart-btn', '+'), name: 'Plus', caption: 'Add to cart', more: { mouse: 'Or + on a focused row. Right-click removes one.', touch: 'The cart\'s − removes one.' } },
    ],
};

const SYMBOLS: HelpGroup = {
    title: 'Symbols',
    items: [
        { sample: cell('dev good-deal', '−20%'), name: 'Green −20%', caption: 'Cheaper than usual' },
        { sample: cell('dev bad-deal', '+35%'), name: 'Orange +35%', caption: 'Dearer than usual' },
        {
            sample: cell('dev good-deal deal-estimate', '≈−40%'), name: 'About −40%', caption: 'Estimate',
            more: 'Few shops, so it also goes through related markets and other currencies. Never counts as a deal.',
        },
        { sample: cell('dev no-data', '—'), name: 'Dash', caption: 'Can\'t judge', more: 'Too few independent shops to judge' },
        {
            sample: html`<span class="help-full-row">${cell('result-name', 'Berries')}${cell('stock no-stock', '54', true)}</span>`,
            name: 'Struck-through row, orange stock', caption: 'Chest full',
            more: 'The shop can\'t take your payment. Not counted in prices.',
        },
        { sample: cell('stock no-stock', '0'), name: 'Orange 0', caption: 'Sold out' },
        {
            sample: cell('stock in-stock', '6'), name: 'Stock of a nearly full chest', caption: 'Room for few trades',
            more: 'The chest is nearly full, so it has room for only this many payments, fewer than the shop\u2019s stock. Hover the number.',
        },
        { sample: cell('stock in-stock', '∞'), name: 'Infinity', caption: 'Admin shop', more: 'Unlimited stock' },
        { sample: html`<span class="info-icon">${icon('info')}</span>`, name: 'Info icon', caption: 'Details', more: 'Lore, enchantments and price history' },
        {
            sample: html`<span class="map-art-icon"></span><span class="map-art-icon is-off"></span>`, name: 'Picture icons',
            caption: 'Map art picture', more: 'A map\u2019s or a bundle\u2019s pictures, as a player with the PVC Trades game mod saw them in the game: opens them large, with where they hang and who sells them. Greyed: map art nobody sent the pictures of yet.',
        },
        {
            sample: cell('result-name', html`Dirt<span class="item-label">“Diamond”</span>`), name: 'Dirt “Diamond”',
            caption: 'Renamed by the seller', more: 'Dirt the seller named “Diamond”: the shop deals only in that exact item. Priced as itself, never as a Diamond.',
        },
        {
            sample: html`<span class="trend-icon trend-down">▼12%</span><span class="trend-icon trend-up">▲3%</span>`, name: 'Down and up arrows',
            caption: 'Price moved', more: { mouse: 'The cheapest price fell or rose in the last hour. Click for its history.', touch: 'The cheapest price fell or rose in the last hour. Tap for its history.' },
        },
        { sample: html`<span class="help-new-row">Item</span>`, name: 'Tinted row', caption: 'New (24 h)', more: 'New in the last 24 hours' },
        { sample: rowButton('favorite-star active', '★'), name: 'Lit star', caption: 'Watched', more: 'An alert when its price drops' },
        { sample: rowButton('add-to-cart-btn in-cart', '+', 2), name: 'Badge 2', caption: 'Twice in the cart', more: { mouse: 'Right-click removes one', touch: 'The cart\'s − removes one' } },
    ],
};

const CLICKS: HelpGroup = {
    title: { mouse: 'Clicks', touch: 'Taps' },
    items: [
        { sample: { mouse: 'Click', touch: 'Tap' }, caption: 'Shop on the map', more: 'Show the shop on the map' },
        {
            sample: { mouse: 'Right-click', touch: 'Long press' }, caption: 'Row menu',
            more: 'Long press on a phone. On a row: copy location, chat or advert, open the wiki, or search an item. On the map: copy the location or details of the ground, shop, art, collectable or player, or add a bookmark there.',
        },
        { sample: 'Ctrl-click', caption: 'Select rows', mouseOnly: true, more: 'Select several rows; the menu then acts on all' },
        { sample: 'Shift-click', caption: 'Select a range', mouseOnly: true, more: 'Select a range of rows' },
        {
            sample: { mouse: 'Click a header', touch: 'Tap a header' }, caption: 'Sort',
            more: { mouse: `Click ${SORT_MORE}`, touch: `Tap ${SORT_MORE}` },
        },
    ],
};

const MENUS_AND_CART: HelpGroup = {
    title: 'Row menu and cart',
    items: [
        {
            sample: menuEntry('Hide this shop'), caption: 'Gone from results',
            more: 'Hide a shop, or all shops of its owner, from the results, alerts, flips and bulk plans. Buying menu › Hidden shops & owners shows them again.',
        },
        {
            sample: html`${muted('★')}${muted(icon('cart'))}`, name: 'Star and cart in the table header', caption: 'Only watched, cart',
            more: 'In the table header: show only watched items, or only the cart',
        },
        {
            sample: menuEntry('Cheaper cart'), caption: 'Swaps to save',
            more: 'Top of the Cart tab: "Save 40 % on 1 item" when the same items cost less elsewhere, or when one can\'t be bought in full. Review, then Swap (Undo in the toast).',
        },
        {
            sample: menuEntry('Chat · Coordinates'), caption: 'Copy route',
            more: 'Cart, Route tab: copy the stops still open as one chat message, or their coordinates one per line',
        },
        {
            sample: menuEntry('Copy'), caption: 'Copy by hand',
            more: 'When the browser won\u2019t let the page copy, the text shows selected: press Ctrl+C, or long-press it. Copy tries again.',
        },
        {
            sample: muted(icon('trash')), name: 'Bin', caption: 'Remove line',
            more: 'Cart tab: first on each line, as the ★ on the watchlist. Removes the trade from the cart; Undo in the toast puts it back, and Clear Cart can be undone the same way.',
        },
        {
            sample: html`<span class="timeline-mark"></span>`, name: 'Ring', caption: 'Bought: off the cart',
            more: 'Route tab: first on each stop. Ticks the stop off as bought: it leaves your cart on every device (Undo in the toast puts it back). Arriving at a stop, here or in the game, does the same. Tap the stop itself to see its shop on the map (while navigating, that buys it too).',
        },
        {
            sample: html`<span class="stop-sold-out">Sold out</span>`, caption: 'Stop sold out',
            more: 'Route tab and route map: the shop has none of that item left, its chest is full, or it stopped selling it since you added it. The stop stays on your route; remove it from the cart if you won\u2019t go.',
        },
    ],
};

const TYPE: HelpGroup = {
    title: 'Type',
    items: [
        { sample: html`<span class="help-field">Buying…</span>`, caption: 'What you want', more: 'Words in any order. Also finds shulker box contents.' },
        { sample: html`<span class="help-field">Paying…</span>`, caption: 'What you pay with' },
        { sample: typed('elytra mending'), caption: 'Elytras with Mending', more: 'Enchantments, alone or with the item' },
        { sample: typed('unbreaking 3'), caption: 'That exact level', more: 'Enchantment levels must match exactly' },
        { sample: typed('"emerald"'), caption: 'Exact name only', more: 'In double quotes: that exact item name only' },
        { sample: typed('sword -netherite'), caption: 'Swords, no netherite', more: 'A leading minus leaves out what the term matches, in either field' },
    ],
};

const PILLS: HelpGroup = {
    title: 'Pills',
    items: [
        { sample: pill('what', 'not', 'Map Art'), caption: 'Category left out', more: 'Buying menu › Exclude categories' },
        { sample: pill('what', 'picture', 'Sunset'), caption: 'One picture\u2019s trades', more: 'The tag on a map art photo: every trade that sells that picture, whatever its item is called' },
        { sample: pill('who', 'within', `${formatRadius(NEARBY.DEFAULT_RADIUS)} of me`), caption: 'Near you', more: NEARBY_MORE },
        { sample: pill('who', 'by', 'Steve'), caption: 'One owner\'s shops', more: 'Buying menu › Browse by: a shop, an owner or the admin shops' },
        { sample: pill('how', undefined, DEALS_FILTER?.label ?? 'Deals'), caption: 'A filter', more: `Filters: ${FILTER_SHORTCUTS}` },
        { sample: pill('how', undefined, priceChangePillLabel(PRICE_DROP)), caption: 'Price fell', more: describePriceChange(PRICE_DROP) },
        { sample: { mouse: 'Click', touch: 'Tap' }, caption: 'Change a pill' },
        { sample: '✕', name: 'Its ✕', caption: 'Remove a pill' },
    ],
};

const MENU: HelpGroup = {
    title: { mouse: 'Menu: click a field', touch: 'Menu: tap a field' },
    items: [
        { sample: menuEntry('Recent'), caption: 'Your last searches', more: 'On top of both menus; the ✕ or Delete forgets one' },
        { sample: menuEntry(DEALS_FILTER?.menuLabel ?? 'Deals'), caption: 'Filters', more: `Buying menu: ${FILTER_SHORTCUTS}, and price changes` },
        { sample: menuEntry('Categories'), caption: 'Narrow by kind', more: 'One per field, each with its number of results' },
        { sample: menuEntry('Biomes', true), caption: 'Browse by place', more: 'Under Browse by, with the admin shops, shops and owners' },
        { sample: menuEntry('Nearby', true), caption: 'Near spawn or you', more: NEARBY_MORE },
        { sample: menuEntry('Exclude categories', true), caption: 'Leave some out' },
        { sample: menuEntry('Hidden shops & owners', true), caption: 'Show them again' },
    ],
};

const VIEWS: HelpGroup = {
    title: 'Views: the tabs under the search',
    items: [
        {
            sample: html`Map <span class="view-tab-count">12</span>`, name: 'Map, 12', caption: 'Shops of your search',
            more: 'Every shop of the search on the map: player shops white, admin shops black. Close shops show as one stacked dot, the best deal in front; click or tap it to see that shop and zoom in on the others. Click or tap the map where no shop is to put the shop away. With Nearby on, its circle shows too. A trade row opens it on that row\u2019s shop; another tab or Back go back. It stays where you zoomed and moved it, with the shop you picked, until your search finds other shops. A number on a tab is what your search has there.',
        },
        {
            sample: muted('Art'), caption: 'Map art from the game',
            more: 'The map art pictures players with the PVC Trades game mod saw in the game, as photos. Maps side by side on a wall show as one larger picture. The pin on a photo shows on one map where it hangs, with how many places; the tag lists the trades that sell that picture. Click a photo to see it large (scroll, pinch, double-click or + - 0 to zoom, drag, save PNG), where it hangs and who sells it (\u2190 \u2192 for the next); a pin shows the place or shop on the map, \u201CShow all on the map\u201D every place at once. Sort by Colour (like pictures together, each group of like colours on lines of its own), Last added, or Size (largest walls first); S M L makes the photos smaller or larger. Near copies (the same picture but for a few pixels) stack as one photo with \u00D7N on it, the original in front: open it and step through the copies (\u2191 \u2193), Mark differences shows what changed. In a browser paired with Sync to a trusted account, Arrange lets you pick maps and drag them into one larger picture, fix one, or remove it, Unstack pictures that only look alike, and Stack ones that are the same.',
        },
        {
            sample: muted('Collectables'), caption: 'The server\u2019s own items',
            more: 'The server\u2019s own items the shops trade or the game mod saw: coins, certificates, vouchers, named gear, mob eggs, claim blocks\u2026, items with lore, a glint or levels no player can give. One tile each, sorted by Type (grouped by what they are for, by name: the GCU Union\u2019s event collectibles, playtime rewards, vouchers, coins, claim blocks, armor, tools, mob eggs\u2026) or Last added (most recently seen first): the item as the game draws it, its name and lore; \u201CN trades \u2192\u201D lists its trades, a pin with the count of its places shows on one map everywhere it was seen: item frames, displays, a placed dragon egg. Buying finds them by name and lore too.',
        },
        {
            sample: muted('In shops \u00B7 Placed \u00B7 All'), caption: 'Sold, placed, or all',
            more: 'Art and Collectables follow your whole search, categories and all. In shops shows what your search\u2019s shops sell; All adds what players saw that no shop sells now, when your search names it (everything without a search); Placed shows what of it players saw placed in the world: items in item frames and displays, pictures on walls. A pin on an item or photo shows its places on one map. With Paying, a shop, Nearby or a filter, only shops can answer: In shops, and Placed only what they sell.',
        },
        {
            sample: muted('Layers'), caption: 'What the Map tab shows',
            more: 'The Layers button on the Map tab turns Players, Player shops, Admin shops, Bookmarks, Collectables and Art on or off, each on its own. Collectables and Art show what your search has, In shops (at the shops that trade it), Placed (where players placed it) or All, each drawn as itself: press one to see it in its tab (Back returns to the map). Choosing layers leaves the map where it is; Show all zooms it out to everything it shows. The map remembers your layers.',
        },
        {
            sample: muted('Route'), caption: 'Your route, while navigating',
            more: 'Start in the cart\u2019s Route tab: your route and you, live on the map. Another tab or Back look elsewhere and keep navigating (stops still tick off when you arrive); the tab brings the map back. End route (or Stop Navigation in the cart) stops.',
        },
    ],
};

const BUTTONS: HelpGroup = {
    title: 'Buttons',
    items: [
        { sample: muted(icon('help')), name: 'Question mark button', caption: 'This help', more: 'Or the ? key, anywhere but in a field' },
        { sample: muted(icon('swap')), name: 'Swap button', caption: 'Swap Buying, Paying' },
        {
            sample: html`${typed('glass')}${muted(BULK_ICON)}`, name: 'Bulk button in Buying', caption: 'Buy in bulk',
            more: 'In Buying, once it has results: how many you need, in items, stacks or shulker boxes. The cheapest shops first, then Add to cart. Several items found (elytra with and without Mending)? Pick one on top.',
        },
        {
            sample: html`${typed('diamond')}${muted(BULK_ICON)}`, name: 'Bulk button in Paying', caption: 'Sell in bulk',
            more: 'In Paying: how many you have. The shops that pay the most for it first, in the currency you get paid in (most buyers\' by default), within what each can pay, then Add to cart.',
        },
        {
            sample: muted(icon('scale')), name: 'Scale button', caption: 'Rates',
            more: 'Exchange rates: type an amount of a currency and see what it is worth in every other, buying or selling. Tap a currency to start from it.',
        },
        {
            sample: muted(icon('trend')), name: 'Rising arrow button', caption: 'Opportunities',
            more: 'Bargains: expensive items and currencies far below what the other owners ask, the most saved first. Round trips: buy low at one shop, sell high to another. Chains: trade step by step to more. + Cart plans the route; the bell alerts you when the top 3 round trips change.',
        },
        {
            sample: muted(extraIcon('sync')), name: 'Cloud button', caption: 'Sync devices',
            more: 'Keep your cart, route, bookmarks, watchlist and hidden shops the same in every browser and in the game mod. Turn it on, then Add a device shows a code to enter on the other one: it works once, for five minutes, and Sync says when the device was added (New code makes another once it expired). No account or password.',
        },
        {
            sample: muted(icon('bookmark')), name: 'Bookmark button', caption: 'Bookmarks',
            more: 'Your personal saved places, synced to your account and shown in the game mod. Add from the game (/pvctrades bookmark add), by right-clicking the map, or in this dialog; disable a bookmark to keep it saved while hiding it from the map and game.',
        },
        {
            sample: muted(icon('star')), name: 'Star button', caption: 'Watchlist',
            more: { mouse: `The items you watch, each with its price drop alert (the bell). ${HEADER_MENU_MORE.mouse}`, touch: `The items you watch, each with its price drop alert (the bell). ${HEADER_MENU_MORE.touch}` },
        },
        {
            sample: muted(icon('cart')), name: 'Cart button', caption: 'Cart and route',
            more: { mouse: `What you plan to buy, its route and navigation; Share puts the cart in a link. ${HEADER_MENU_MORE.mouse}`, touch: `What you plan to buy, its route and navigation; Share puts the cart in a link. ${HEADER_MENU_MORE.touch}` },
        },
    ],
};

const ANYWHERE_KEYS: HelpGroup = {
    title: 'Anywhere',
    items: [
        { sample: anyOf(['/'], ['Ctrl', 'F']), name: 'Slash, or Control F', caption: 'Search' },
        { sample: keys('?'), name: 'Question mark', caption: 'This help' },
        { sample: keys('Alt', '1…4'), name: 'Alt 1 to 4', caption: 'Filters on, off', more: FILTER_SHORTCUTS },
        { sample: keys('Ctrl', 'Shift', 'X'), name: 'Control Shift X', caption: 'Swap Buying, Paying' },
        { sample: keys('Esc'), name: 'Escape', caption: 'Close a dialog or menu', more: 'Never leaves a view: use its tabs or Back' },
    ],
};

const TAB_KEYS: HelpGroup = {
    title: 'On the view tabs',
    items: [
        { sample: anyOf(['\u2190'], ['\u2192']), name: 'Left, Right', caption: 'Previous, next view', more: 'Trades, Art, Collectables, Map (and Route while navigating), round; Tab onto the chosen tab first' },
        { sample: anyOf(['Home'], ['End']), caption: 'First, last view' },
    ],
};

const SEARCH_KEYS: HelpGroup = {
    title: 'In the search',
    items: [
        { sample: keys('Alt', '↓'), name: 'Alt Down', caption: 'Open the menu' },
        { sample: anyOf(['↓'], ['↑']), name: 'Down, Up', caption: 'Menu, then rows', more: 'Through the menu; with the menu closed, ↓ goes into the results' },
        { sample: anyOf(['→'], ['←']), name: 'Right, Left', caption: 'Into a list, back', more: 'Open the highlighted list (Biomes, Nearby…) and go back' },
        { sample: keys('Enter'), caption: 'Pick' },
        { sample: keys('Delete'), caption: 'Forget a recent search' },
        { sample: keys('Backspace'), caption: 'Remove the last pill', more: 'In an empty field; in a list it goes back' },
        { sample: keys('Esc'), name: 'Escape', caption: 'Close menu, then clear' },
    ],
};

const ROW_KEYS: HelpGroup = {
    title: 'On a row',
    items: [
        { sample: anyOf(['↓'], ['↑']), name: 'Down, Up', caption: 'Next, previous row', more: '↑ on the top row goes back to the search' },
        { sample: anyOf(['Home'], ['End']), caption: 'First, last row' },
        { sample: anyOf(['PgUp'], ['PgDn']), name: 'Page Up, Page Down', caption: 'Page up, down' },
        { sample: keys('Enter'), caption: 'Shop on the map' },
        { sample: keys('+'), name: 'Plus', caption: 'Add to cart' },
        { sample: keys('Shift', 'F10'), name: 'Shift F10', caption: 'Row menu', more: 'Or the Menu key' },
        { sample: keys('Ctrl', 'Space'), name: 'Control Space', caption: 'Select the row' },
        { sample: keys('Shift', '↓↑'), name: 'Shift Down or Up', caption: 'Select more rows' },
        { sample: keys('Ctrl', 'A'), name: 'Control A', caption: 'Select all' },
        { sample: keys('Esc'), name: 'Escape', caption: 'Unselect, then search', more: 'Clears the selection, then goes back to the search' },
    ],
};

const NAVIGATING: HelpGroup = {
    title: 'Navigating with the game mod',
    items: [
        {
            sample: html`<span class="help-travel">${extraIcon('walk')}${extraIcon('elytra')}${extraIcon('boat')}</span>`, name: 'Arrow, elytra and boat',
            caption: 'How you travel',
            more: 'The marker on the navigation map, while the PVC Trades game mod reports you: an arrow the way you look when walking or swimming (with waves), else an elytra, a boat, a minecart, a horse or a saddle for another mount.',
        },
        { sample: muted('about 20 s'), caption: 'Time to next stop', more: 'At the speed the game mod reports, from 2 blocks a second: to 5 seconds, or in minutes.' },
        {
            sample: muted('Position from the game'), caption: 'Where you are from',
            more: 'Exact and at once from the game mod; else from the map server, seconds late. Leaving the game switches to the map server at once.',
        },
        {
            sample: html`<span class="help-look-ring"></span>`, name: 'Ring', caption: 'Shop you look at',
            more: 'The shop you look at in the game is ringed on the navigation map, its trades beside it.',
        },
    ],
};

/** The tabs of the help dialog, in order; the first opens first */
export const HELP_TABS: readonly HelpTab[] = [
    { id: 'table', label: 'Table', columns: [[SAMPLE_ROW, CLICKS, NAVIGATING], [SYMBOLS, MENUS_AND_CART]] },
    { id: 'search', label: 'Search', columns: [[TYPE, PILLS, VIEWS], [MENU, BUTTONS]] },
    { id: 'keys', label: 'Keys', columns: [[ANYWHERE_KEYS, SEARCH_KEYS, TAB_KEYS], [ROW_KEYS]], note: 'On a Mac, ⌘ for Ctrl.' },
];
