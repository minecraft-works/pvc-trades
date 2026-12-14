# ADR-052: Ratchets for Dependency Rules and File Sizes

## Status
**Implemented** - 2026-12

## Context

The 2026-12-13 review found the guardrails mostly switched off where the new
code lives:

- **File sizes.** AGENTS.md says files stay under ~400 lines and functions
  under ~75, but `.oxlintrc.json` and `eslint.config.js` switched
  `max-lines` and `max-lines-per-function` off for whole folders (`app`,
  `cart`, `dialogs`, `favorites`, `map`, `navigation`, `rendering`,
  `quick-search`, `routing`, `valuation`, `search`, `data-loader`,
  `history`, five sync files, all scripts). Nothing stopped a file in those
  folders from growing.
- **Dependency rules.** `lint:deps` cruised only `src` and `tools`: the
  Workers and scripts (39 files importing `src/`) were never checked. There
  were no rules for `map-art`, `bulk` or `sync`. `library-no-dom` had a run
  of spaces inside its regex (`cart|                navigation`), so
  `navigation` never matched, and `main\.ts/` (with a slash) could never
  match a file either.

Turning the rules on at once would fail on today's code, and splitting that
code is other work. A switch-off per folder hides every future growth too.

## Decision

Both checks become **ratchets**: the rule applies everywhere, today's
offenders are listed one by one in a committed baseline, and the baseline
may only shrink. A new offender, a grown one or an entry no longer needed
fails `npm run check`.

### Dependency rules (`.dependency-cruiser.cjs`)

`lint:deps` cruises `src tools workers scripts`. The rules added:

| Rule | Forbids |
|------|---------|
| `library-no-dom` (fixed) | `library.ts` importing `main.ts`, `dialogs`, `favorites`, `rendering`, `cart`, `navigation`, `map` (except `map-math`, `worlds`) |
| `pure-no-ui` | pure code (`library.ts`, `valuation/`, `routing/`, the pure files of the mixed folders) importing UI code |
| `workers-scripts-no-ui` | `workers/` and `scripts/` **reaching** UI code, through any chain of imports |
| `workers-no-stores` | `workers/` reaching `src/stores/` through any chain |
| `scripts-no-stores` | `scripts/` reaching `src/stores/` through any chain (tests may set them up) |
| `pure-no-stores` | pure code and the shop data pipeline reaching `src/stores/`: they take their settings as a parameter (replaces `valuation-no-ui-stores`) |
| `<feature>-ui-private` | another folder statically importing the UI of `map-art`, `bulk` or `sync`, other than its entry modules |
| `<feature>-entry-<module>` | an entry module imported statically by anything but today's importers |

The rules from before stay: `stores-no-ui` (stores import no UI code),
`telemetry-no-stores` (`src/telemetry/` imports no stores, data loader or
search: it cannot reach names or queries), `sw-isolated` and `sw-pure` (only
the service worker imports `src/pwa/sw-*.ts`, and they import only each
other and `src/constants/pwa.ts`), `no-import-main`, `no-circular`,
`no-test-imports` and `no-orphan-deps`; ADR-051 added
`contracts-only-contracts` (`src/contracts/` imports only contracts and
packages) and `workers-only-contracts` (`workers/` imports from `src/` only
`src/contracts/` and the pure modules the rule lists).

UI code is `main.ts`, the UI folders (`app`, `dialogs`, `favorites`,
`navigation`, `quick-search`, `rendering`) and the UI files of the mixed
folders. `MIXED_FOLDERS` at the top of the config lists, per folder, its
pure files (`map`, `cart`, `bulk`, `map-art`, `sync`: any other file there,
a new one too, counts as UI until it is listed) or, for `search`, its UI
files (`index.ts`, `search-sort.ts`). Pure means no DOM, no fetch and no
stores.

The feature boundaries encode today's import graph exactly:

| Entry | Statically imported only by |
|-------|------------------------------|
| `map-art/map-art-marks.ts` (initial: the rows' icon state) | `app/trade-rows.ts`, `rendering/trade-renderer.ts` |
| `map-art/map-art-rows.ts` | `app/history-lazy.ts` (a lazy chunk) |
| `bulk/bulk-dialog.ts` | `app/bulk-trade-dialog.ts` (loaded by `import()`) |
| `sync/sync-dialog.ts`, `sync/sync-service.ts` | `app/sync-lazy.ts` (loaded by `import()`) |

Dynamic `import()` and `import type` are allowed anywhere (they keep the
code out of the importer's chunk, ADR-021), so `dialogs/trade-details.ts`
may still `import()` `map-art-view.ts`. A new entry or importer is a
reviewed change to the `featureBoundary()` call. The rules end at a marked
line of the `forbidden` array, so another rule block can be appended after
it without editing them.

Today's violations are in `.dependency-cruiser-known-violations.json`
(dependency-cruiser's own baseline format, used with `--ignore-known`): the
four Worker tests that import the map art index schema, which reaches
`stores/block-conversions-store.ts` through `library.ts` and
`valuation/item-identity.ts`. Moving that schema to `src/contracts/`
(plan P1-1) removes them. The config sets `baseline.mode: 'shrink-only'`
and `staleEntriesSeverity: 'error'`: `lint:deps` fails on a fixed violation
still listed, and `npm run lint:deps:baseline` only removes entries. The
path rules have a unit test, `scripts/dependency-rules.test.ts`, with
examples each rule must forbid and allow, so a regex typo like the run of
spaces fails a test.

### Size ratchet (`npm run lint:size`)

The size rules leave both linters: `.oxlintrc.json` and `eslint.config.js`
no longer have `max-lines` or `max-lines-per-function`, nor any per-folder
switch-off. `scripts/check-size-baseline.ts` is their one home (ADR-025:
each rule runs in exactly one tool): a linter's config can only switch a
rule off per file, not allow one function 214 lines and fail it at 215.

- **Limits** (`SIZE_RULES` in `scripts/size-baseline.ts`, first match wins):

  | Files | File | Function |
  |-------|------|----------|
  | `*.test.ts` (unit and property tests) | none | none |
  | `features/**`, `tests/helpers/**` | none | none |
  | `tests/**/*.spec.ts` | none | 200 |
  | every other `.ts` in `src`, `workers`, `tools`, `scripts`, `tests` | 400 | 75 |

  Tests keep their exemptions: a unit test or a step file is a list of
  cases, each short, that reads better in one file than spread over
  several, and a `describe` callback is as long as its cases. A spec's
  Playwright test drives a whole user flow, so it keeps the 200 lines it had.
- **CLI scripts** get the same limits as all other code, with no exception:
  none passes them today, and an entry script stays thin by calling tested
  functions in a pure module (as `check-parse-safety.ts` and
  `parse-safety.ts`).
- **Counting** (`scripts/size-measure.ts`, TypeScript's parser): a line
  counts when it holds code; blank lines and lines with only comments do
  not, as ESLint's rules with `skipBlankLines` and `skipComments`. A
  function counts from its first to its last line, nested functions
  included; immediately invoked functions and overload signatures are left
  out. On today's code it finds the same 25 functions with the same counts
  as ESLint did.
- **Identity.** A function is named by where it sits:
  `createCart > onClick`, `Cart.add`, `describe('cart')`; a repeated name
  gets ` #2`. A renamed offender shows as fixed (old name) and new (new
  name): move its entry by hand.
- **Baseline** `.size-baseline.json`: lines allowed per file
  (`files`) and per function (`functions`, by path then name). Today: no
  file (counted this way, no file passes 400 lines) and 25 functions,
  mostly `createXxxHandler` factories in UI modules.
- **Failures:** a file or function over its limit and not listed (`new`),
  longer than listed (`grown`), shorter than listed (`shrunk`: lower the
  entry, so the room cannot be used again) or listed but no longer over the
  limit, renamed or removed (`fixed`).
- `npm run lint:size:baseline` (`--shrink`) rewrites the baseline: shorter
  entries lowered, fixed ones dropped; it never adds or raises one.

`lint:size` runs in `check:fast` (about 3 s) and `check`.

## Updating the baselines

| Situation | What to do |
|-----------|-----------|
| You split a function or fixed an import | Run `npm run lint:size:baseline` or `npm run lint:deps:baseline` and commit the smaller baseline |
| You renamed or moved a baselined function or file | Move its entry in `.size-baseline.json` by hand, same number |
| A new file or function passes a limit | Split it; never add an entry |
| A new import breaks a rule | Import a pure module, or use `import()` through the feature's entry |
| A new pure file in a mixed folder | Add it to `MIXED_FOLDERS`, so Workers and pure code may import it |
| A new lazy entry for a feature | Add it with its importers to the `featureBoundary()` call, in review |

A baseline entry is never added or raised to make a check pass. The one
exception is a deliberate change of a limit or a rule, which updates this
ADR in the same change.

## Consequences

- No folder switches the size rules off; every file and function is held
  at its size today or below. Burning the size baseline down to empty is
  plan P3-7.
- Editors no longer underline a long function as you type; `lint:size`
  (in the pre-push `check:fast`) reports it instead.
- Workers and scripts are checked: a Worker cannot pull a store or the DOM
  into its bundle through a pure-looking module.
- `lint:deps` takes about 10 s for the four folders (in `check` only).
