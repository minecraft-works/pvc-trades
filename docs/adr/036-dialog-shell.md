# ADR-036: Shared Dialog Shell and Patterns

## Status
**Implemented** - 2026-12; extended with the shared patterns (one family) 2026-12, then applied to every modal but the maps; content-driven widths and header switches 2026-12

## Context

Each dialog (exchange rates, watchlist, cart, shared cart, item details,
privacy) had grown its own frame, header, close button, tabs and type sizes.
The cart used filled pill tabs and the exchange rates underlined ones; one
title was blue, others had an emoji; the close ✕ was a text glyph in four sizes;
the watchlist's actions were colour emoji (🔔 🗑️ ✏️ 💾) among the monochrome
icons of the rest of the app; and the text was larger than in the trade table,
which is the part of the app that reads well. On a phone the cart stacked each
trade's controls under a divider, doubling its height.

`openDialog()` gave the focus to the first control, usually the ✕ or the
cart's Share button, which Chrome then drew with a focus ring on opening: a
highlighted button that looked like a bug and depended on the dialog.

The shell fixed the frame, but the content kept drifting. The redesigned
Buy in bulk dialog (ADR-041) was liked for being touch friendly, yet the
product owner found it "not in line with" the Shopping Cart and Flips, and
asked for one shared, touch-friendly design that every modal follows.

### Audit (2026-12, before the patterns)

| Dialog | Header | Height | Rows | Controls | Footer |
|--------|--------|--------|------|----------|--------|
| Cart, Cart tab (600px) | "Shopping Cart", Share, ✕; tabs | content-sized, up to 84dvh | text (name, badge, ← cost, shop) wrapping on one line; 24px − qty + ; divider; **bin at the end** | 24px bordered square buttons | Clear Cart (danger) left; ITEMS / TOTAL COST boxes in the body |
| Cart, Route tab | same | same | player name box; timeline rows (dot, stop, overworld and Nether coordinates) | 26px Chat / Coordinates buttons | Start Navigation (primary) right |
| Buy / Sell in bulk (440px) | two lines: muted "Buy in bulk" over the item and its enchantments | content-sized | shop button (name over owner), cost over "n × price" right | 44px stepper and segmented control everywhere (also with a mouse); 34px chips in a box of two rows that scrolled | muted count over bold total left, 44px "Add to cart" right, full width on a phone |
| Flips (460px) | "Flips", ✕ | fills the height only because its list is long | cards: item and profit, BUY / SELL grid, meta and "+ Cart" | 26px "+ Cart", alert toggle button | none |
| Exchange rates (460px) | "Exchange Rates", ✕ | content-sized | 44px rows: name, big value | 48px fields, 40px pill segmented control | none |
| Watchlist (400px) | "Watchlist", ✕ | content-sized, anchored at the top so deleting rows shrinks it downwards | **★ leads** (stops watching), name, bell and pencil at the end | 28px icon buttons, 32px add button | alerts note and notification switch |
| Help (900px) | "Help", ✕; tabs | fixed min(84dvh, 620px) | sample grids | tabs | none |
| Item details (400px) | "Item Details", ✕ | content-sized | sections, not rows | none | none |
| Shared cart (520px) | "Shared Cart", no ✕ (a decision) | content-sized | info and "×qty" | Import / Replace, Add, Cancel in the body, right-aligned | none |
| Shop map, navigation, results map | own full-map layout (rectangles in the page since ADR-058), floating title pill and ✕ | own | — | — | — |

Differences that made them read as different apps: two header conventions
(a single title, the bulk dialog's two-line block); three heights (content,
fixed, full); remove at the end of a cart line but the ★ at the start of a
watchlist row; four stepper and segmented sizes (24, 40, 44, 48px) chosen
per dialog, none following the pointer; chips in an inner scrolling box;
primary actions in the footer (bulk, route) or in the body (shared cart);
rows at 0.8rem (cart, flips) or 0.85rem (bulk, watchlist).

## Decision

- **One shell** in `styles/dialog.css` (layer `dialogs`): `.app-dialog` (frame,
  backdrop, width from `--dialog-width`, anchored 8dvh from the top so a
  changing height never moves its top edge, height up to
  `--dialog-max-height`, min(84dvh, 760px)), `.dialog-header`
  with `.dialog-title` and `.dialog-close`, `.dialog-tabs`/`.dialog-tab`
  (underlined, selected by `aria-selected`), a scrolling `.dialog-body`,
  `.dialog-footer` (hidden while all its buttons are), `.dialog-rows` and
  `.dialog-row` (dark strips 2px apart, like the trade rows), `.dialog-button`
  with `--primary` and `--danger`, `.icon-button`, `.dialog-input`,
  `.dialog-section-title` and `.dialog-hint`. A dialog's own stylesheet only
  styles its content.
- **Header**: one line. `.dialog-title` says what the dialog is ("Buy in
  bulk"); a tabbed dialog's tabs follow it on that line ("Shopping  Cart ·
  Route", "Help  Table · Search · Keys"; they had a line of their own under
  the header until the product owner asked for one line, and the cart's
  title was "Shopping Cart"; on a phone the cart's Share shows only its
  icon); what it is about goes in a muted `.dialog-subtitle` inside the
  title, on the same line ("Elytra Mending · Unb III"), cut off with an
  ellipsis (the full text is the title's tooltip and accessible name). No
  two-line title blocks. Header actions (Share) sit before the ✕.
- **Width follows the content.** Each dialog sets `--dialog-width` in its
  own stylesheet: 400–480px by default, the width of a form or a list of
  short rows. A list whose rows would wrap or cut needlessly at that width
  on a desktop may be wider, up to 640px; a phone always gets the screen's
  width (`min(--dialog-width, 100vw - 20px)`). Reviewed with the live data
  at 1280px (December 2026), after the product owner found Flips "cramped
  unnecessarily" on a wide screen:
  - **Flips 640px** (was 460): a step such as "Buy 1,728 Emerald block
    “Nestor's Emeralds” at Spring Cleaning" wrapped, and its total and the
    card's profit took lines of their own. At 640 each step and its total
    share one line (`tests/layout-dialog-family.spec.ts` checks it). Since
    the steps read give → get ("8 Diamond block → 1,728 Emerald block
    “Nestor's Emeralds” at Spring Cleaning", ADR-044) there is no total
    column; the width keeps a step and its shop on one line.
  - **Buy / Sell in bulk 560px** (was 460): the item chips hold each
    variant's name and enchantments, which tell the variants apart; at 460
    most were cut off. Its shop rows read fine at any width, so not 640.
  - **Cart 480px, exchange rates 460px, watchlist 400px**: unchanged. Their
    rows (a line's amount, name and stepper; a currency and its worth; a
    watched item and its two icons) fit on one line already; wider would
    only move the figures away from their names.
- **One width** (replaces the content-driven widths above). Side by side,
  the list dialogs at five widths (400 to 640px, help 900) looked like
  different apps, and the product owner found the cart narrow next to
  Flips. First the list dialogs (`.app-dialog--tall`) and the shared cart
  got one width and forms and details (item details, sync) a narrower
  440px; the product owner then asked why sync was narrower, so now every
  dialog has the one width, set once on `.app-dialog` in dialog.css, and
  no dialog sets its own. The width was 640px (Flips) at first, which put
  help in its one-column legend; the
  product owner found that cramped ("we have the space, help was
  better"), so it is 900px, help's old width: help has its two columns
  again, Flips' steps never wrap, and in the cart the prices sit in a
  column by the stepper, like a receipt. A screen narrower than that gets
  its width less 20px. Checked by
  `tests/layout-dialog-family.spec.ts`.
- **Header actions** sit before the ✕: a button with a label (the cart's
  Share), or an icon switch (the Flips alert's bell: `.icon-button` as
  large as the ✕, `aria-pressed`, the state in its tooltip and a toast to
  confirm it). A dialog explains itself in tooltips and toasts, not in
  lines of text above its content.
- **Height**: a list dialog (cart, bulk, flips, watchlist, rates) adds
  `.app-dialog--tall` and always takes the full height, like Flips: the
  body scrolls between a fixed header and footer, and the dialog does not
  resize as rows come and go. The help is tall too, so switching tabs never
  resizes it. Form and detail dialogs (item details, shared cart) stay
  content-sized.
- **Touch sizes follow the pointer**: `--dialog-control` (32px) sizes
  buttons, the ✕, steppers, segments, chips and fields;
  `--dialog-control-small` (28px) icon buttons and the steppers on rows.
  Both are 44px on `(pointer: coarse)`, where fields also get 16px text (iOS
  zoom; since ADR-060 a floor in `base.css` for every field of the app). A desktop stays as compact as the trade table, a phone gets 44px
  targets, and no dialog sets its own control sizes. Every dialog's
  stylesheet is in the `dialogs` layer: from a later layer (the watchlist's
  rules sat in `overlays`) a fixed size beats the shared one whatever the
  specificity (ADR-033), which is how the watchlist's add button stayed
  32px on a phone.
- **Controls** (`styles/dialog-controls.css`, layer `dialogs`): one stepper
  (`.dialog-stepper`: `.dialog-stepper-button` − and + with line icons,
  `.dialog-stepper-value` a number or a field), one segmented control
  (`.dialog-segmented` of `.dialog-segment`, a radio group, as tall as the
  stepper so they share a row) and chips (`.dialog-chips` of `.dialog-chip`
  with `-name`, `-badge`, `-count`) that **wrap** onto as many lines as they
  need: the body scrolls, never a box of chips.
- **Row anatomy**: [`.dialog-row-lead` action] [`.dialog-row-main`:
  `.dialog-row-title` over a muted `.dialog-row-meta`]
  [`.dialog-row-figures`: `.dialog-row-figure` over a meta] [trailing
  control]. The row's own destructive action (remove, `.icon-button--danger`)
  or the watchlist's ★ **leads** it: the watchlist already did, and at the
  front it is far from the stepper's +, so a slip never removes a line
  (removing still has its Undo toast). A route stop's collected toggle
  leads its row the same way. A row, or its main part, that is itself a
  button (pick a currency, show a shop on the map) is a
  `button.dialog-row` or `button.dialog-row-main`: one rule gives it the
  touch height and hover.
- **Footer**: left to right, a destructive action (`--danger`, Clear Cart)
  or Cancel,
  the summary (`.dialog-summary`: a muted `.dialog-summary-label` over the
  bold `.dialog-summary-total`, an optional `.dialog-summary-detail`) and the
  primary action (`--primary`), which takes the whole width on a phone.
- **Type** follows the trade table: 0.85rem body and row titles,
  0.75–0.8rem secondary text, 0.95rem titles in the text colour, small
  capitals for section titles.
- **Icons**: `icon()` (`src/rendering/icons.ts`) draws line icons in the text
  colour, in the style of the search fields' ✕. No emoji on controls or titles.
  The watchlist's ★ stops watching an item, as on the trade rows. The
  stepper's − and + are in `icons.ts` because the cart (initial chunk) uses
  them.
- **Initial focus**: the `.dialog-body` has `tabindex="-1" autofocus`, so it
  takes the focus on opening (the arrow and page keys scroll it, Tab goes on
  to its first control) and no button lights up. A dialog that asks for a
  decision (the shared cart) still puts `autofocus` on its main button.
- **Scroll stays inside**: popups contain their scroll, and the page is
  locked while a modal is open. `html:has(dialog:modal)` gets
  `overflow: hidden` (and `overscroll-behavior: none`, no pull to refresh),
  so a wheel, swipe or page key that reaches the end of a dialog, or lands
  on its backdrop, never scrolls the trade table behind it (the window), for
  every modal, maps included, with no state to keep in sync. The page keeps
  its scroll position, and its `scrollbar-gutter: stable` keeps the layout
  from shifting. The `.dialog-body`, the modal itself and the non-modal
  popups that scroll (the field menus' `.search-suggestions`, the row menu,
  the shop map's group list) have `overscroll-behavior: contain`. iOS
  Safari honours both from 16; a JavaScript lock (fixed body) was not worth
  its code for older versions. Since ADR-060 the rule (in `base.css`) also
  locks the page while a layer marked `data-locks-page` shows: an open field
  menu's backdrop, which dims the page on a phone, so a swipe on it no
  longer scrolls the trades, and the search with its menu, away.
- The map and navigation dialogs keep their own full-map layout (rectangles in the page since ADR-058: the Map and Route views).
- **Tabs slide and swipe**: every tabbed dialog (the cart's Cart/Route, the help's
  Table/Search/Keys; no other dialog has tabs, the maps are left out) uses
  one shared mechanism, `attachTabSlide({ tablist, host })` in
  `dialogs/tab-swipe.ts`, with the gesture rules pure in
  `dialogs/tab-swipe-gesture.ts`. It only watches the tabs'
  `aria-selected` (a MutationObserver), so each dialog keeps selecting its
  tabs its own way (click, arrow keys, Home/End) and a swipe just clicks
  the tab it leads to: `aria-selected`, `tabindex`, focus and the
  announcement are those of a tab change.
  - **Slide**: the new panel comes in from the side its tab lies on (a
    later tab from the right) while the old one leaves the other way,
    200 ms, ease-out, Web Animations on `transform` only. The old panel
    stays shown (`.tab-slide-ghost`, `inert`, absolutely over the new
    one's place, its scroll position kept) until it is out, so the body
    keeps its height and nothing is laid out twice. The underline is each
    tab's border, so it just switches. Instant with
    `prefers-reduced-motion: reduce` and with the animations off in tests
    (ADR-003).
  - **Swipe**: Pointer Events, `pointerType` `touch` only (a mouse drag
    still selects text). The panels' holder (`.tab-slide-host`) and the
    panels have `touch-action: pan-y pinch-zoom`, so vertical scrolling and
    zoom stay native and the scroll stays contained. A gesture is a tab
    swipe only once it moves at least 16 px sideways and more than twice as
    far as up or down (within about 27° of horizontal); nothing moves before.
    One that moves 10 px up or down first is a scroll for good, even when
    it drifts sideways: no drag, no tab change. Chrome decides `pan-y` on the
    first movement, so a thumb that drifts sideways before going up gets no
    native scroll; the page then scrolls the panel by the finger itself.
    However a gesture ends (lift, `pointercancel`, `lostpointercapture` when
    the finger's element is drawn again, the tab changed elsewhere, the page
    hidden, the dialog closed), the panels go back and the neighbour is
    hidden again. A swipe never starts in a field or in a part that scrolls
    sideways (or has `data-no-tab-swipe`). The panel follows the finger,
    its neighbour beside it, with resistance past the first or last tab; it
    changes the tab past a quarter of the width or on a flick
    (0.4 px/ms, at least 30 px), a flick back cancels, else it springs
    back. The new tab takes the focus unless the focus is in a field that
    stays shown.
  - **Lazy**: the help chunk and the cart's `cart-lazy` chunk load it with
    `import()`, so the initial chunk does not even list it.
- The rule lives in AGENTS.md; `.github/skills/dialog-design/SKILL.md` is
  the checklist for creating or changing a modal and lists the justified
  exceptions. No lit helpers: the markup of each pattern is a few lines,
  and a shared helper would have to sit in the initial chunk for the cart.

### Applied so far

- **Buy / Sell in bulk**: tall; "Buy in bulk" with the item as subtitle;
  item chips wrap; shared stepper and segmented control; rows in the
  anatomy (shop button as the main part, cost as figures); shared footer
  summary and primary button; 460px like Flips at first, 560px since the
  width review, 900px with the others (see One width).
- **Cart tab**: tall; 900px (480px until the one width); remove leads each line; the line is a
  shopping line: what you buy bold with its enchantments ("**1× Elytra**
  Mending · Unb III") over its meta (the shop), the price of one purchase
  on the right ("16× Diamond block", muted), then the shared stepper (−
  disabled at 0). Lines and totals share one grid, so the prices are one
  column and the totals sit under a rule in the same columns (ITEMS under
  the products, TOTAL COST under the prices); on a phone the item takes
  the top line and the price the line under it. It read "1728× Emerald
  block" over "← 8× Diamond block · shop", right to left, then give → get
  as a trade line, with the totals in two boxes (ADR-041). The totals stay in the body:
  they are lists that can be long, and the footer has to stay one compact
  line (Clear Cart left, Start Navigation right on the Route tab).
- **Route tab**: each stop is a row: the button that marks it collected
  leads it (a ring, a check once collected, filled for the next stop while
  navigating; it was a 12px dot), what to hand over and get there in all
  (give → get) over the shop is the
  main part (shows it on the map), the overworld over the Nether
  coordinates are the figures, and the distance line shares that column.
  Shared copy buttons and player name field, no boxes around them.
- **Flips**: tall (the reference); "+ Cart" is a `.dialog-button`, so it
  is 44px on touch. Later (ADR-044) the alert switch became a bell in the
  header, the card lost its item title row and the explanatory lines, and
  the dialog became 640px wide on a desktop.
- **Exchange rates**: tall; the shared segmented control for Buying ·
  Selling and shared field sizes (were 40 and 48px everywhere); each
  currency a `button.dialog-row` with its worth as the figure ("1 per 72"
  over "Diamond" the other way round).
- **Watchlist**: tall; rows in the anatomy (★ lead, name main, alert and
  rename trailing); the alerts note is the footer's summary; its CSS moved
  from `favorites.css` (overlays) to `favorites-dialog.css` (dialogs), and
  the add button follows `--dialog-control`, as tall as its field.
- **Shared cart**: what the link holds is the subtitle ("Shared Cart  3
  trades"); rows in the anatomy (what you buy over its shop, the price
  with "×3" under it as the figures, as in the cart);
  Cancel, Add to cart and Replace / Import in the footer, the main choice
  last and full width on a phone; as wide as the cart (the list width).
- **Cheaper cart** (in the Cart tab): Review, hide, Swap and Swap all use
  the shared sizes instead of a fixed 44px.
- **Item details**: "What you get" or "What you pay" as the subtitle.
- **Help**: tall instead of its own fixed height. Each tab is a legend, like
  a phone's settings list: rows in the shared strip look, the caption (what
  you scan) on the left and its sample, drawn with the table's own classes,
  on the right; every row keeps a chevron slot, so captions start at one x
  and samples end at one x, the way the table's numbers line up. A row with
  more to tell is a `button.dialog-row` (`aria-expanded`) whose chevron
  turns as the explanation opens under it; the `title` tooltip stays for a
  mouse. A wide panel shows two columns of these lists (each column grows on
  its own, so opening a row never moves the other); a phone one. On a touch
  screen it speaks of taps and long presses, leaves out what needs a mouse
  (Ctrl- and Shift-click selection) and the hover-only tips; the Keys tab
  stays, since a tablet or phone with a keyboard still reports a coarse
  pointer and every shortcut works there. Earlier
  layouts, a sample column beside the captions (subgrid tiles, then rows on
  a phone), lined up in theory but read badly on a phone: samples
  zig-zagged between the column's edges, a gap opened in the middle of most
  rows, and the explanations hid behind a hover a touch screen doesn't
  have. A mini table row with numbered markers was considered and left out:
  at 390px the row's seven cells barely fit, and a number to look up is not
  "at a glance".

### Exceptions

The map, navigation and results map dialogs keep their own full-map layout
(rectangles in the page since ADR-058: the Map and Route views),
and the Map Art viewer (`#map-art-dialog`, ADR-049) is a full-screen photo
viewer: the picture is the point, so it fills a dark stage with the details
in a panel beside it; its controls are the shared ones, 44px on touch.
Flips keeps its cards (each tells one trip in two numbered steps with
their totals, ADR-044) and the cheaper cart its review grid (current and suggested
shops in columns); their buttons are the shared ones. Text links inside
content (the flip steps' shop names, the wiki links in Item Details) are
not 44px targets, under WCAG 2.5.8's inline exception, so the content stays
compact. The cart's ITEMS / TOTAL COST lists stay in the body and the
shared cart keeps no ✕ (see above).

## Consequences

- A new dialog is mostly markup; AGENTS.md lists the classes and the
  skill the checklist.
- Changing the look of all dialogs is one or two files.
- With a mouse the cart's stepper is 28px and the bulk stepper 32px; on a
  touch screen everything is 44px, so a phone's cart lines are a little
  taller than before (two lines of text beside a 44px stepper).
- The focus test checks that the cart dialog's body has the focus;
  `tests/layout-dialog-family.spec.ts` checks that the list dialogs share
  the full height, that the cart's remove, the watchlist's ★ and a route
  stop's toggle lead their rows at the same place, and, on a phone device
  (Playwright emulates the coarse pointer only with `isMobile` and touch),
  that every dialog's controls are 44px; the bulk scenarios check that the
  item chips wrap rather than scroll.
- A desktop's rates fields and rows, and the cheaper cart's buttons, are
  smaller than before (they were 44-48px for every pointer).