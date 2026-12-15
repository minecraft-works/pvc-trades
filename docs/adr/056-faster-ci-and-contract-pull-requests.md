# ADR-056: Faster CI: E2E in Playwright's image, incremental mutation testing, the contract's pull request to the mod

## Status
**Implemented** - 2026-12

## Context

Three things in CI cost time or hands:

- **E2E setup.** Each E2E shard ran `npx playwright install-deps chromium`
  (apt) and restored or downloaded Chromium before the first test: 10 to 20
  seconds a shard, and once 9.5 minutes when an Ubuntu mirror was slow.
- **Mutation testing.** Stryker mutated every listed module on every pull
  request that touched one: 46 minutes for a change of a few lines. The
  config had `incremental: true`, but the incremental file lived in
  `.stryker-tmp/` and nothing kept it between runs, so every run was a full
  one. Several pure modules the 2026-12 review split out (contracts, search
  filters and hints, map art page state, scope pills) were not mutated.
- **The contract's copies in the game mod** (ADR-051). After every contract
  change someone copied `docs/{sync-protocol/examples,shop-deals,map-art,contracts}`
  into the mod's `src/test/resources/` by hand and set its `contract.ref`;
  until then the mod built against the old contract.

## Decision

### 1. E2E jobs run in Playwright's Docker image

The `e2e` job of `ci.yml` (its shards and the PWA tests) runs in
`mcr.microsoft.com/playwright:v<version>-noble`: Chromium and its system
libraries are in the image, so the apt, cache and download steps are gone.
`setup-node` still installs the `.nvmrc` Node (the image's own is newer), and
`npm ci` and the tests run as before (sharding, `E2E_PREVIEW=1`, the report
artifacts).

- `--user 1001`, as Playwright's CI guide does: the runner's own user (the
  image's `pwuser`), so the checkout, `HOME` (`/github/home`, where npm keeps
  its cache) and the tool cache stay writable and git trusts the workspace.
  As root, files in the workspace would be root's and git would call the
  checkout's ownership dubious. Chromium runs without its sandbox either way
  (Playwright's default).
- `--ipc=host --init`, as Playwright's Docker guide recommends: Chromium
  needs more than Docker's 64 MB of shared memory, and an init process reaps
  the servers Playwright starts and stops.
- **The tag follows the lockfile.** A Playwright release only finds the
  browsers of its own release. `scripts/check-playwright-image.ts` (in
  `npm run lint:lockfile`, so in `check` and CI's static job) fails when a
  workflow's image is not the `@playwright/test` and `playwright-core` of
  `package-lock.json`, and prints the tag to set.
- **Dependabot cannot move it.** Its `github-actions` ecosystem updates
  `uses:` references only, and its `docker` ecosystem reads Dockerfiles,
  Compose files and Kubernetes manifests, not a workflow's `container:`.
  Playwright therefore has its own Dependabot group (listed first: a
  dependency joins the first group it matches); its pull request fails
  `lint:lockfile` with the new tag, which is pushed to that pull request by
  hand.

### 2. Incremental mutation testing

Stryker keeps its incremental file in `reports/stryker-incremental.json`,
and `mutation-testing.yml` keeps it in the Actions cache (restore and save
separately, key `stryker-incremental-<run id>`, restored by prefix):

- The **weekly run** passes `--force`: it tests every mutant and saves a
  fresh file on `main`. Incremental runs miss changes outside the mutated
  and test files (a helper a mutated module imports, a dependency update);
  the weekly run catches up.
- A **pull request** restores the newest file of its own earlier runs, else
  of its base branch (cache scopes), so only mutants in changed code, or
  covered by changed tests, run. It saves its file for its next push.
- **workflow_dispatch** has a `force` input; a narrower `mutate_pattern`
  keeps the other files' results in the file.
- The file is saved after a failed or partial run too (Stryker writes what
  it has tested).

The `mutate` list gains the review's pure modules (`src/contracts/*.ts`,
`search/{empty-results-hints,result-filters,scope-sides,shop-suggestions,shop-summary,sort-state}`,
`map-art/map-art-page-state`, `quick-search/scope-pill-specs`,
`data-loader/mapping-rules`, `stores/{settings-file,valuation-settings}`,
`app-config`); `valuation/*.ts` and the `bulk/` list already held the rest.
The workflow's `paths` follow the list.

### 3. The contract's pull request to the mod

`mod-contract.yml` runs on a push to `main` that changes the copied folders
(and by hand). It checks out the mod with the `MOD_REPO_TOKEN` secret, makes
its copies equal to `docs/` with `scripts/copy-contract.ts`, sets
`contract.ref` to the pushed commit and opens a pull request from the fixed
branch `contract/sync`, listing the changed copies and saying the mod's code
may need porting (the mod's CI tells). While that pull request is open, the
next contract change adds a commit on top, so a port pushed to the branch is
kept; once it is merged or closed, the branch starts again from the mod's
`main`.

- What is copied comes from the mod: its `ContractDriftTest.FOLDERS` and
  `NOT_COPIED`, read from its source (`scripts/contracts/contract-copies.ts`,
  pure, with tests). Only JSON files in those folders are added, changed or
  removed; the text is written as the mod's Spotless keeps JSON (LF, no
  trailing whitespace, one final newline), so an unchanged file never shows
  as a change.
- Without the secret the run ends with a notice. The token is a fine-grained
  personal access token for the mod repository only, with *Contents* and
  *Pull requests* read and write; `GITHUB_TOKEN` stays read-only. The mod
  is checked out without persisted credentials, after `npm ci`; git pushes
  through `gh auth setup-git`, which reads the token from the environment.
  No `${{ }}` of untrusted input inside a script.
- A pull request opened with a personal access token starts the mod's CI
  (one opened with `GITHUB_TOKEN` would not).

## Consequences

- E2E shards start testing sooner, and no longer depend on Ubuntu's mirrors.
  A Playwright update needs one more line in its pull request (the check
  says which).
- A pull request's mutation run takes the dry run (about 3 minutes) plus its
  changed mutants, not 46 minutes; the weekly run stays complete. A pull
  request whose cache was evicted (7 days unused, or the 10 GB limit) runs
  in full once.
- A contract change reaches the mod as a pull request within minutes; the
  contract-change skill's copy step is done by the workflow when the secret
  is set.
