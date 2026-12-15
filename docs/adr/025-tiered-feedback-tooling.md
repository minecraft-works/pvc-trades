# ADR-025: Tiered Feedback Tooling

## Status
**Implemented** - 2026-11; type-aware oxlint and TypeScript 7 added 2026-12 (see the update below)

## Context

ADR-022 made hooks cheap enough for agents, but the loop was still slow and
serial. Measured on one Windows machine (16 logical cores) while ~8 agents
were building and running E2E at the same time, so wall-clock numbers are
inflated; CPU seconds are the load-independent figure:

| Step | Before | After |
|------|--------|-------|
| ESLint, cold cache, single thread | 168 s CPU | 156 s CPU (oxlint takes over 211 rules) |
| ESLint, cold cache, `--concurrency=auto` | n/a (off by default) | 59 s wall vs 289 s wall single thread (same load), 215 s CPU |
| ESLint, warm cache | 7.6 s | 5-18 s (load dependent) |
| oxlint, whole repo | n/a | 1-4 s |
| `tsc --noEmit` | 8 s idle, 31-49 s under load | 5 s warm with `--incremental`, 15 s under load |
| Pre-commit, 1 staged file | ESLint 33 s + tsc 38 s + all unit tests 8 s = 79 s | oxlint 1.5 s + cached ESLint 6 s + `vitest related` 4.5 s |
| Pre-push | `npm run check`, serial, 26 s warm (more cold) | `npm run check:fast`, parallel, 8 s |
| `npm run check` | serial, 26 s warm | parallel, 16 s warm |

ESLint's `TIMING` output shows no single expensive rule: the typed
typescript-eslint, SonarJS and jsdoc rules each cost 2-7 % of the rule time, and
the rest is building the TypeScript program. Moving rules to a native linter
therefore saves little CPU; running ESLint on several threads is the big win.

Other problems: the commit hook ran the full typecheck and every unit test for
any change, `check` ran its 10 independent steps one after another, `package.json`
had five duplicate scripts (`test:bdd*`, `test:all`, `test:property`), and
nothing pinned the Node or npm version or the editor settings.

## Decision

- **oxlint for fast, non-type-aware rules.** `.oxlintrc.json` enables the 211
  ESLint core, typescript-eslint and unicorn rules that oxlint implements,
  with the same options and the same per-file overrides as `eslint.config.js`.
  `eslint-plugin-oxlint` (`buildFromConfigFile`, last in the ESLint config)
  switches those rules off in ESLint, so each rule runs once and the two
  configs cannot drift. Not moved, because oxlint reports different results
  than the ESLint rule for this code base (they stay in ESLint):
  `unicorn/no-useless-undefined`, `unicorn/consistent-function-scoping`,
  `unicorn/prefer-dom-node-text-content`, `unicorn/prefer-array-index-of`,
  `unicorn/prefer-module`. `unicorn/prefer-string-starts-ends-with` also
  stays: oxlint misses `'abc'.indexOf('a') === 0`, which ESLint reports.
  `eslint/no-empty-pattern` stays in ESLint because the test fixtures disable
  it with an `eslint-disable` comment that ESLint would otherwise report as
  unused.
- **ESLint keeps** every type-aware rule (moved to oxlint in the 2026-12
  update below) and every project rule: no
  `innerHTML`/`insertAdjacentHTML`, mutation guards, `functional/*`,
  `jsdoc/*`, `sonarjs/*`, `regexp/*`, import sorting, unused imports, the
  quote/semicolon style rules. No rule is dropped. It runs with
  `--concurrency=auto` and `--cache`.
- **Parallel scripts** with `npm-run-all2` (`run-p -l --aggregate-output
  --continue-on-error`): each task's output stays together under a label and
  every failure is shown, not only the first. `npm run check` stays the full
  gate; `npm run lint` runs oxlint and ESLint; `lint:oxlint`, `lint:eslint`
  and `lint:fix:*` run them separately. Duplicate scripts are removed and
  `bddgen` is called directly.
- **Three tiers:**
  1. *Commit* (lint-staged): oxlint `--fix`, cached ESLint `--fix` on the staged
     files, stylelint, htmlhint, and `vitest related --run` for staged
     `src`/`tools`/`workers` files. The full typecheck and all tests are not run
     here: they cost more than the rest together and the push tier runs them.
  2. *Push* (`npm run check:fast`, parallel): typecheck, all unit tests, oxlint
     on the whole repo, stylelint, htmlhint, file names, parse safety.
  3. *CI and before finishing*: `npm run check` (adds typed ESLint on the whole
     repo, knip, dependency rules, lockfile lint, coverage thresholds) and E2E.
- **Incremental `tsc`** with the build info in `node_modules/.cache/tsc`.
- **Toolchain pin:** `engines.node >=24`, `packageManager` npm 11.19.1,
  `.nvmrc` (24), `.editorconfig`   (UTF-8, 4 spaces; 2 for JSON, YAML,
    feature files and TOML). It sets no `end_of_line` yet: tracked files are a
    mix of CRLF and LF until a separate renormalisation commit.
- **`src/chatlog/` moved to `tools/chatlog/`.** It is an offline CLI the app
  never imports. `tools/` is type-checked, linted, tested (vitest includes
  `tools/**/*.test.ts`), and covered by knip, dependency-cruiser and ls-lint. It
  is outside the `src/**` coverage scope, so the coverage thresholds describe
  the app only.

### Update 2026-12: type-aware oxlint and TypeScript 7

`oxlint-tsgolint` (oxlint's type-aware backend, built on TypeScript 7) went stable
and implements all 53 type-aware typescript-eslint rules this project enables.

- **The type-aware typescript-eslint rules moved to oxlint.** `.oxlintrc.json`
  sets `options.typeAware` and lists them with the same options (including
  `return-await: error-handling-correctness-only` from `strictTypeChecked`) and
  the same per-file overrides; `buildFromConfigFile` reads `typeAware` and
  switches them off in ESLint. Equivalence was checked by running tsgolint
  (headless, per-file rule sets taken from ESLint's resolved config) against
  ESLint: no findings on the code base, identical findings (116) with every
  rule enabled on every file, and identical findings (59) on a probe file with
  violations of 51 of the rules. A simulation of oxlint's overrides gave the
  same per-file rule set as ESLint for all 390 files. No typed rule stays in
  ESLint for differing results.
- **ESLint keeps `projectService`.** Over 60 functional and SonarJS rules read
  type information, so ESLint still builds a program; the change removes the
  typed typescript-eslint rules' share (single-thread CPU 145 s to 122 s cold).
  tsgolint checks those rules in 1.5-5 s.
- **The service worker's tsconfig is `src/pwa/tsconfig.json`** (was
  `tsconfig.sw.json`). tsgolint, like `tsserver`, only finds files named
  `tsconfig.json`; it linted the worker in an inferred non-strict DOM project
  and reported 58 false `no-unsafe-*` errors. ESLint's `projectService` now finds
  it too, so its parser override is gone.
- **TypeScript 7 type-checks.** `@typescript/native` is `typescript@7`
  (the Go compiler: cold `typecheck` 2-5 s instead of 14-20 s under load,
  warm under 1 s); the `typescript` package is `@typescript/typescript6`, the
  TypeScript 6 API that typescript-eslint, knip, dependency-cruiser and the
  Stryker checker import. Both packages provide a `tsc` binary and npm links
  either one depending on install order, so `typecheck` calls
  `node_modules/@typescript/native/bin/tsc` explicitly (`tsc6` is TypeScript 6).

## Consequences

- A commit costs seconds instead of over a minute, so the hook has no reason
  to be bypassed. A type error or a failing unrelated test is now found at
  push time, not commit time.
- Typed ESLint findings on files that were not staged are only found by
  `npm run lint` / `check` and CI. CI must run oxlint as well as ESLint.
- A rule is enforced by exactly one linter. When enabling a rule, add it to
  `.oxlintrc.json` only if oxlint gives the same result on the code base;
  otherwise configure it in ESLint.
- ESLint reports an `eslint-disable` directive for an oxlint-owned rule as
  unused. Keep such rules in ESLint if a directive is needed.
- Multi-threaded ESLint uses more total CPU (each thread builds a TypeScript
  program) for a much lower wall time; on a busy shared machine pass
  `--concurrency=off`.
- Type-aware typescript-eslint rules go in `.oxlintrc.json` (tsgolint), like
  the other rules oxlint implements. A new `tsconfig` must be named
  `tsconfig.json` to be found by tsgolint and `projectService`.
- tsgolint and `tsc` follow TypeScript 7: options removed in 7.0 (for example
  `baseUrl`) cannot be used. Tools that import `typescript` get version 6
  until they support TypeScript 7's API.
- An operating system policy can refuse oxlint's unsigned native binary
  (Windows Smart App Control did after a reboot; oxlint has no WebAssembly
  build). Scripts and hooks therefore run oxlint through
  `scripts/run-oxlint.ts`: outside CI it skips a binary that cannot load with a
  warning, and `eslint.config.js` then keeps oxlint's rules on in ESLint, so no
  rule goes unchecked (lint is slower). In CI a binary that cannot load fails
  the build. Rules that only exist in `.oxlintrc.json` (for example the
  `waitForTimeout` ban) are then checked by CI alone.
- Smart App Control can also refuse only `tsgolint.exe`, which runs the
  type-aware rules. `scripts/tsgolint-blocked.ts` recognises exactly that (on
  Windows, outside CI: the start fails with `UNKNOWN`/`EPERM`/`EACCES` and
  `cmd.exe` reports Application Control's error 4551). `run-oxlint.ts` then
  warns, runs oxlint with `.oxlintrc.no-type-aware.json` (its other rules
  still run) and has ESLint check the type-aware rules oxlint owns, and only
  those (`scripts/eslint-type-aware.ts`: `OXLINT_TYPE_AWARE_IN_ESLINT=1` keeps
  them on in `eslint.config.js`, a rule filter skips the rest). Every entry
  point goes through `run-oxlint.ts` (lint, check, check:fast, both hooks), so
  each rule is still checked once per run; CI runs them in oxlint as before.
- Smart App Control can also refuse oxc-parser's native binding
  (`@oxc-parser/binding-win32-x64-msvc`, a `.node` file), which knip parses
  with. oxc-parser's napi-rs loader (`src-js/bindings.js`) then tries its
  WebAssembly builds by itself (`NAPI_RS_FORCE_WASI=true` would prefer them
  everywhere; `=1` no longer does anything), and the one usable from Node,
  `@oxc-parser/binding-wasm32-wasi`, is a devDependency (~2 MB plus
  `@emnapi/*` 2.0 alphas; no `os`/`cpu` fields, so it installs everywhere,
  and the native binding still wins where it loads, as in CI). Same parser,
  same knip results, a little slower. `scripts/run-knip.ts` (the `knip`
  scripts) recognises the block (on Windows, outside CI: `ERR_DLOPEN_FAILED`
  with Application Control's message, `scripts/oxc-binding-blocked.ts`), says
  so in one line and hides Node's WASI `ExperimentalWarning`; otherwise it
  just runs knip. A WebAssembly build of another release may not match the
  parser, so the binding is pinned to exactly the installed oxc-parser
  version: `npm run lint:lockfile` (`scripts/check-wasm-binding.ts`) fails
  on any drift with the `npm install -D -E` command to run, and Dependabot
  ignores the binding, so a knip upgrade that moves oxc-parser fails until
  the binding follows.
- Smart App Control can refuse oxc-resolver's native binding too
  (`@oxc-resolver/binding-win32-x64-msvc`), which knip resolves modules
  with. Its WebAssembly build cannot be a devDependency like
  the parser's: it declares `cpu: ["wasm32"]`, so `npm ci` fails with
  `EBADPLATFORM` on every machine (as an optionalDependency npm skips it
  everywhere). And as published it cannot read a Windows file: the WASI
  program only knows POSIX paths and sees the drive as a folder named `C:\`.
  So `run-knip.ts`, when it recognises the block (the same check,
  `scripts/oxc-binding-blocked.ts`), fetches the build of exactly the
  installed oxc-resolver version once into
  `node_modules/.cache/oxc-resolver-wasi/<version>/` (`npm pack`, which
  checks the registry's integrity; a new version is fetched on its own, so
  nothing has to be kept in step) and preloads `scripts/knip-wasi-resolver.ts`
  into knip. That opens the drive to WASI as `/`, loads the build through
  napi-rs's `NAPI_RS_NATIVE_LIBRARY_PATH` (set only while oxc-resolver
  loads, as oxc-parser reads it too) and wraps its `ResolverFactory` so the
  paths knip passes in and gets back are translated (`scripts/wasi-paths.ts`).
  knip then reports the same as in CI, a little slower (17 s). CI never
  takes this path.
