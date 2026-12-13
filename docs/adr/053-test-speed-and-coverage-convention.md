# ADR-053: Test Speed and the Coverage Convention

## Status
**Implemented** - 2026-12. Builds on ADR-022 (agent feedback loop) and
ADR-025 (tiered tooling).

## Context

Three things made the unit tests slower and less telling than they could be
(codebase review of 2026-12-13, items P4-1, P2-1, P2-2 and P2-6):

- **Every file was isolated.** Vitest started a fresh module graph for each
  of the 172 test files (~0.7 s each on a loaded machine) and itself
  suggested `isolate: false` (≥ 6 s of a 13–16 s run).
- **Coverage used a hand-kept denylist** of 30 lines. It left out all of
  `src/cart/` (including `static-route.ts`, `cart-order.ts` and
  `route-text.ts`, which the game mod ports), all of `favorites/`,
  `navigation/` and `rendering/` (with their pure, tested modules), and never
  measured `workers/` or `scripts/`. New DOM files in folders the list did not
  name (the map art page and viewer) were measured at 0 %.
- **Nothing asked for tests.** Five pure modules had none
  (`map-art-seriation.ts`, `route-plan-store.ts`, `valuation.ts`,
  `valuation-model.ts`, `share-limits.ts`), and a new one could join them.

## Decision

### 1. Two Vitest projects

`vitest.config.js` has two projects:

- **pure**: `src/**/*.test.ts` and `tools/**/*.test.ts` with `isolate: false`
  and `pool: 'threads'`: the files of a worker share their loaded modules.
- **isolated**: `workers/**` and `scripts/**` (stubbed `fetch`, D1, Durable
  Objects, file system), plus every page test that would change what a later
  file in the same worker sees. `needsIsolation()` in
  `scripts/test-convention.ts` finds those by their text: `vi.mock()` /
  `vi.doMock()` (the mocked module stays loaded), `vi.resetModules()`,
  `Object.defineProperty(globalThis, …)` (a non-configurable global breaks the
  next file that defines it), and `vi.stubGlobal()` without
  `vi.unstubAllGlobals()`. Today that is most store tests, `players.test.ts` and
  `shop-processor.test.ts`.

The pure project passed repeated runs with `--sequence.shuffle.files`. A test
that leaks state into another file belongs in the isolated project: the
automatic rule moves it there as soon as it mocks or stubs as above.
`vitest related` (lint-staged) and Stryker work with the projects unchanged.

Measured on the shared development machine, before and after in the same
minutes (the load varies a lot): `npm run test` 8.1 → 3.4 s and
16.3 → 7.9 s; `npm run test:coverage` 7.5 → 6.0 s and 14.3 → 10.0 s,
while coverage now also measures the Workers and scripts.

### 2. Coverage by convention

`scripts/test-convention.ts` is the one definition of what unit tests answer
for, shared by `vitest.config.js` and the test-presence check (section 3):

- **Browser-tested modules** draw or wire the page; the E2E scenarios cover
  them and unit coverage leaves them out:
  - by name: `*-view.ts`, `*-viewer.ts`, `*-dialog.ts`, `*-dialogs.ts`,
    `*-page.ts`, `*-panel.ts`, `*-setup.ts`, `*-lazy.ts`, `*-loader.ts`,
    `*.worker.ts` (a Web Worker's entry), and `index.ts` in `src/`;
  - by folder: `src/app/` (wiring), `src/rendering/`, `src/navigation/`,
    `src/quick-search/` (the field menus);
  - and `UI_FILES`, a short list of DOM modules whose name does not say so.
    A new DOM module gets a name from the list above instead.
- **Command-line scripts** are the top-level `scripts/*.ts` (knip's entries
  too); the modules they use live in sub-folders or have tests.
- **Everything else is measured**: `src/**`, `workers/**` (Workers have no
  DOM, so their entries count) and the scripts' modules. A file with a unit
  test of its own is always measured, whatever its name.

The include list is computed when the config loads, so there is nothing to
keep up to date. Thresholds:

| Scope | Lines | Others |
|-------|-------|--------|
| All measured files | 89 % | statements 88 %, branches 83 %, functions 87 %: the floors of what was measured before (now statements 90.9, branches 85.8, functions 90.7, lines 92.1 %) |
| `src/routing/**`, `src/contracts/**` | 95 % | – |
| The cart's pure files the mod ports or links carry (`static-route`, `cart-order`, `route-order`, `route-text`, `shopping-list`, `share-*`, `cart-restore`) | 95 % | – |
| The pure sync files (`sync-protocol`, `sync-entries`, `sync-engine`, `sync-client`) | 95 % | – |

A threshold glob that matches no file (`src/contracts/**` before it exists)
passes.

### 3. Test-presence ratchet

`npm run lint:tests` (`scripts/check-test-presence.ts`, in `check` and
`check:fast`) fails when a module that unit tests answer for (not
browser-tested, in `src/` or `workers/`) has no `*.test.ts` next to it,
unless it is in `scripts/test-presence-baseline.json`. A module that only
declares types and constant data needs none: interfaces, type aliases,
`declare`, `import type`/`export type`, and `const`s whose value is literal
data (literals, object and array literals of them, arithmetic on them,
`as`/`as const`/`satisfies`). It has nothing a unit test could run, and its
values are covered where they are used (`src/constants/*.ts`, added
2026-12-13 when `constants.ts` was split by concern). A call (a Valibot
schema), a function, a name of another value, a spread or a value import
makes it code that needs a test. The baseline only shrinks: an entry whose
file now has a test, is gone, or needs no test fails the check until it is
deleted. It started with the 31 modules that had no test once the five above
got theirs, and is empty since the split of `constants.ts`.

## Consequences

- Unit tests run in about half the time; pre-commit `vitest related` and the
  pre-push `check:fast` gain the same.
- Coverage numbers now include the Workers, the scripts' modules and the
  pure cart files, and exclude every DOM module, so they say how well the
  pure code is tested.
- A pure module cannot arrive without a test, and the remaining untested
  ones are listed in one file.
- A test that leaks state across files without matching the isolation
  patterns (for example a module singleton it changes and never resets)
  can make another file fail depending on the order. The shuffle runs did
  not find one; if one appears, make the test reset what it changes, or
  stub a global with `vi.stubGlobal()` (which moves it to the isolated
  project).
- `src/map-art/map-art-seriation.ts` stays at ~66 % branches with tests of
  everything it does: its 2-opt step never shortens a nearest-neighbour
  path (the only stretches it tries begin with an item nearer than the next
  one, and the nearest-neighbour path has already visited all of those), and
  the `?? 0` fallbacks of indexed reads cannot be reached.
