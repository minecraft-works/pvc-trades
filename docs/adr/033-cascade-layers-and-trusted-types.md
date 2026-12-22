# ADR-033: Cascade Layers and Trusted Types

## Status
**Implemented** - 2026-11

## Context

Two web platform features were added in the overhaul's web hardening, and
both set rules every later change has to follow.

**CSS cascade.** `styles.css` imported 15 stylesheets plus Leaflet's CSS, and
which rule won depended on the import order *and* on selector specificity
across files. Overrides in later files only worked when their selectors were
at least as specific as the rule they replaced; some rules existed only to
out-specify a rule in another file, others were dead because a more specific
rule elsewhere always won. Leaflet's CSS beat the `* { margin: 0 }` reset of
`base.css` only through its specificity.

**DOM XSS.** The app renders shop, item, owner and player names from a public
feed. lit-html templates escape them, and ESLint forbids `innerHTML`,
`outerHTML`, `insertAdjacentHTML` and `unsafeHTML` in our code. Nothing
enforced that at runtime, though, and third-party code (Leaflet) still
assigns markup strings: its zoom buttons and `divIcon({ html })` marker
icons. Script URL sinks appeared too: registering the service worker
(ADR-026) and starting the shop data worker (ADR-032).

## Decision

### 1. One cascade layer per stylesheet

`styles.css` declares the order once and imports every file into a layer:

```css
@layer base, leaflet, layout, dialogs, components, mobile, overlays, states, test;
```

| Layer | Files |
|-------|-------|
| `base` | `base.css` (reset, custom properties, reduced motion) |
| `leaflet` | Leaflet's own CSS (bundled, no CDN) |
| `layout` | `search.css`, `trade-table.css` |
| `dialogs` | `dialog.css` and `dialog-controls.css` (the shared dialog shell and controls, ADR-036), `cart-and-route.css`, `rates-dialog.css`, `favorites-dialog.css` (the watchlist, moved out of `overlays` so the shared touch sizes apply), `map-dialog.css`, `navigation-dialog.css` |
| `components` | `quick-search.css`, `flips.css` (`dashboard.css` until the dashboard was removed, ADR-034) |
| `mobile` | `mobile.css` |
| `overlays` | `trade-details.css`, `favorites.css` (the trade table's watch star and filter), `toast.css` (`privacy.css` until the privacy dialog was removed, ADR-028) |
| `states` | `states.css`: states of the page that every component's look gives way to (the focus given back, drawn without a ring; ADR-060) |
| `test` | `test-mode.css` (animations off in E2E, ADR-003) |

A later layer beats an earlier one whatever the selector specificity, so a
rule's layer decides first and specificity only within a layer. The order is
the old import order, except that Leaflet comes right after `base`, keeping
the result its specificity used to produce. Rules that only won through
specificity across files were moved next to the rule they must beat or
removed. Files contain no `@layer` blocks of their own, and nothing is
imported unlayered (unlayered rules would beat every layer).

`prefers-reduced-motion` moved from the test stylesheet to `base`, so it
applies to users, not only to tests.

### 2. Trusted Types required for scripts

The CSP (`<meta>` in `index.html`) has `require-trusted-types-for 'script'`
and allows exactly four policies:

```
trusted-types lit-html default service-worker shop-data-worker;
```

- **`lit-html`**: lit's own policy for its templates.
- **`default`** (`src/rendering/render.ts`): the browser calls it for any
  string assigned to a markup sink without a policy, which in this app is
  only Leaflet. `restrictMarkup()` keeps the tags Leaflet and our marker
  icons are made of (plain `div`/`span` with a class and `aria-hidden`
  spans) and escapes every other `<` and `>`,
  so an injected `<img onerror>` becomes text. It is a safety net, not an
  API: our code still never assigns markup.
- **`service-worker`** (`src/pwa/register.ts`) and **`shop-data-worker`**
  (`src/data-loader/shop-processor.ts`): named `createScriptURL` policies
  that return only the one URL they were made for. Since a policy needs a
  string, the worker is imported with Vite's `?worker&url`.

`src/csp.test.ts` checks the CSP's hosts against `public/config.json` and that
the named policies are listed. Browsers without Trusted Types ignore the
directive; the lit escaping and the lint rules still apply there.

## Alternatives considered

- **Higher specificity or `!important` for overrides**: the problem we had;
  every fix makes the next override harder.
- **One stylesheet per component with scoping (`@scope`, CSS modules)**: a
  bigger rewrite, and Leaflet's global CSS would still need ordering.
- **No default policy**: Leaflet's `innerHTML` assignments would throw. Its
  zoom control and `divIcon` would have to be replaced, for little gain over
  a policy that only admits their tags.
- **A permissive default policy** (return the string unchanged): it would
  disable Trusted Types for every sink.

## Consequences

- A new stylesheet is imported into an existing layer (or a new one added to
  the `@layer` statement in its intended place); overrides go in a later
  layer instead of using a more specific selector.
- Stylelint's `no-descending-specificity` stays off: it compares selectors
  across layers, where specificity no longer decides.
- A new script URL sink (another worker, a module loaded by URL) needs its
  own named policy that accepts only its URL, listed in the CSP; otherwise it
  throws in browsers with Trusted Types.
- New third-party code that assigns markup strings must fit the default
  policy's tag list, or it renders escaped; widen the list only with plain,
  attribute-free tags.
- A CSP violation shows up as a thrown `TypeError` in the console; the E2E
  tests run in Chromium, which enforces Trusted Types, so they catch it.
