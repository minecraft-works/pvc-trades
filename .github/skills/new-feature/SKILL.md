---
name: new-feature
description: Use when adding a user-visible feature to pvc-trades (or changing what one does), from the first pure function to the help entry, so it meets the definition of done in AGENTS.md - pure logic with tests, scenarios for the happy path, an error, touch and keyboard, a help entry, an ADR when the pattern is new, the contract in both repositories when a message changes, and no ratchet growing.
---

# New feature

The definition of done is in [AGENTS.md](../../../AGENTS.md) ("Definition of
done for a feature"). This is the workflow that gets there. Read AGENTS.md
first (where code goes, rules, runtime constraints) and the ADRs of the area
you touch. A larger feature can start from `docs/templates/feature-spec.md`.

## 1. Decide where it goes

- Pure logic (no DOM, no fetch, no store singletons: settings come in as a
  parameter) goes in a pure module of its domain folder, the UI in a module
  named for what it is: `-view.ts`, `-dialog.ts`, `-page.ts`, `-panel.ts`,
  `-setup.ts`, `-lazy.ts`, `-loader.ts` (`scripts/test-convention.ts`: these
  are browser-tested and left out of coverage; anything else is measured
  and needs a sibling test).
- A pure file in a mixed folder goes in `MIXED_FOLDERS` of
  `.dependency-cruiser.cjs`. A new lazy entry of `map-art`, `bulk` or `sync`
  goes in its `featureBoundary()` call.
- What the first render does not need loads on demand (`loadOnce()`,
  ADR-021); its constants live in its lazy module, not in `src/constants/`.
  Elsewhere only `import type` it: a static import pulls it back into the
  initial bundle. Until it is in, the UI must not act on what it cannot show
  (a list stays closed).
  A new lazy chunk over ~2 kB brotli gets a `size-limit` entry in
  package.json (~5 % above its size).
- A new store is a class in `src/stores/` (ADR-005). If it should follow the
  player across devices, it is a sync collection: see the `contract-change`
  skill.

## 2. Pure logic with tests

- Write the pure module and its `*.test.ts` next to it first: the cases that
  would fail without the feature and its edge cases, once each. No tests
  that restate the implementation or only check constants.
- `npx vitest run <file>` while working; `npm run lint:tests` and
  `npm run lint:size` must stay green without touching their baselines
  (files under 400 lines, functions under 75).

## 3. Wire the UI

- A factory with injected dependencies (`createXxxHandler(deps)`), wired in
  an `app/*-setup.ts`, reaching other handlers lazily through `App`.
- lit-html templates only; untrusted names as text. Dialogs: the
  `dialog-design` skill. Messages: `showToast()`. A trade shown outside the
  table reads give → get (`tradeLineTemplate()`).
- Colours from the `styles/base.css` tokens, CSS in the matching
  `styles/*.css` file and layer, line icons from `icon()` (`extraIcon()`
  when only lazy code draws it).

## 4. Scenarios

At least one scenario each for:

| Kind | Example |
|------|---------|
| Happy path | The user does the thing and sees the result |
| An error | The Worker answers 500, the lazy chunk fails to load (`toastLoadFailure()`), the data is the stored copy, nothing matches |
| Touch | On a phone (`isMobile`, coarse pointer): the controls are 44px, a long press or swipe works, nothing needs hover |
| Keyboard | The feature is reachable and usable without a mouse (Tab, Enter, Esc, arrow keys) |

Write them in `features/*.feature` with steps in `features/steps/` (the
`scenario-writing` skill lists the fixtures and helpers, and "Steps that
check what they say"). Tag them `@error`, `@touch` (which emulates the
touch screen) and `@keyboard`: `npm run lint:scenarios` fails a new feature
file without one of each. A feature that changes an existing one keeps its
scenarios' coverage: rewrite them, don't drop them
(`npm run lint:scenarios:unused` lists the steps a deleted scenario left).
Run only them:
`npx bddgen; node node_modules/@playwright/test/cli.js test --project=chromium --grep "<feature>"`.

## 5. Help entry

Anything the user sees in the table, a symbol, a row action, a search syntax
or a shortcut gets an entry in the help dialog (see "The help dialog" below).
README's feature list and keyboard table get a line too when the feature is
one players would look for.

## 6. ADR and docs

- A new pattern, a new trade-off or a new external dependency gets an ADR
  (`docs/adr/`, the next free number), listed in AGENTS.md's Documentation
  section and README's ADR list.
- Update `docs/architecture.md` (the flow, the lazy chunk table, the
  persistence table for a new localStorage key) and `docs/glossary.md` for a
  new domain term. AGENTS.md changes only when a convention, command or the
  structure changes.

## 7. Contracts

If the feature changes what a Worker or the game mod sends or reads (a sync
collection, a message, the shop deals, map art, a shared constant or the
route order), follow the `contract-change` skill: both repositories change.

## 8. Finish

- `npm run check` (and `npm run lint`) green; `npm run test:e2e` for UI
  changes (`test:e2e:pwa` for the service worker); `npm run build` and
  `npm run size` after runtime changes: the initial chunk must not grow
  without a reason in the commit.
- Ratchets never grow: never add to `.size-baseline.json`,
  `.dependency-cruiser-known-violations.json` or
  `scripts/test-presence-baseline.json`; shrink them when you fix something
  (`lint:size:baseline`, `lint:deps:baseline`).
- Conventional commits that explain why; never `--no-verify`.

## The help dialog

The help dialog explains every column, symbol, row action, search syntax
and shortcut, at a glance: tabs (Table, Search, Keys), each a legend of
rows (shared `.dialog-row` strips, 44px on touch): the caption (at most ~5
words) on the left, the sample on the right, in its real table styling.

- When you add or change one, add or update its item in its group in
  `dialogs/help-content.ts` (and the column header's `title` in
  `rendering/table-header.ts`).
- Draw the sample with the app's own classes (helpers in
  `dialogs/help-samples.ts`) and put any longer explanation in `more`,
  never a paragraph: its row becomes a button with a chevron that shows it
  under the row when tapped (and its tooltip).
- Captions start at one x and samples end at one x per column; two columns
  of lists on a wide panel (`HelpTab.columns`), one on a phone.
- A group with `layout: 'row'` ("A row": the table's columns) is drawn on a
  desktop (a wide panel and a mouse) as one trade row across the panel, the
  table's column headers over it and each caption under its cell with a
  short line up to it; on a touch screen it is a list like the others.
- Words that differ by pointer are `{ mouse, touch }` ("Click"/"Tap",
  "Right-click"/"Long press"; the touch text leaves out hover-only tips),
  shown by `(pointer: coarse)`; an item only a mouse can do (Ctrl-click) is
  `mouseOnly`.
