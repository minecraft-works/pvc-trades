# ADR-071: Scenarios That Check What They Say

## Status
**Implemented** - 2027-01

## Context

Bugs kept reaching `main` although every feature had scenarios. A scenario
audit (2027-01-01) found why: the scenarios passed without checking what
they claimed, contradicted each other, or had been rewritten away.

- **Steps that ignore their values.** 40 step parameters were `_`-prefixed:
  "the distance should be {int} blocks" only checked that the timeline was
  visible, so "Distance accounts for nether travel" (ADR-008) tested nothing;
  "they should be numbered 1, 2, 3" counted three rows of a timeline that
  has no numbers; "I add an overworld shop at (x, z)" added the Emerald shop
  for any coordinates; the watchlist Givens swapped "Diamond Pickaxe" and
  "Mending Book" for whatever row came first, so a scenario listing both
  passed with one entry; "a shop starts selling {string} for …" always
  sold an elytra for diamonds.
- **Givens that only documented.** "the next shop is at (100, 200)", "the
  route is optimized from (0, 0)" and "navigation is not active" had empty
  bodies; one scenario named shops at (400, 400) and (100, 100) that the
  mock data never had.
- **Fixtures that can't tell behaviours apart.** Colour and Last added gave
  the same two-picture order; the "route recalculates" move kept the same
  nearest stop; "should not have been polled" was read before a poll could
  happen.
- **Coverage rewritten away.** Map scenarios were rewritten in eight commits
  between 2026-12-17 and 12-29 (−18/+15 in one); 18 step definitions were
  left without a scenario, and the feature intros and ADR-058 kept
  describing the old behaviour (a modal map, Escape leaving the Map view)
  while the scenarios said otherwise.
- **The Definition of done unenforced.** 44 of 61 feature files lacked an
  `@error`, `@touch` or `@keyboard` scenario, and several touch scenarios
  never ran on a touch screen: `@touch` is what turns the emulation on.

## Decision

`npm run lint:scenarios` (`scripts/check-scenarios.ts`, pure checks in
`scripts/scenario-checks.ts`) runs in `check:fast`:

1. **Honest steps.** A step definition with a `_`-prefixed parameter after
   its fixtures, or with an empty (comment-only) body, fails.
2. **Definition of done tags.** Every feature file has a built (not `@wip`
   or `@skip`) scenario tagged `@error`, `@touch` and `@keyboard`, the
   feature's and a rule's tags counting for their scenarios. A feature with
   no such aspect says so where it is read: a feature tag `@no-touch`
   (`@no-keyboard`, `@no-error`) with a comment `# @no-touch: <reason>` above
   `Feature:`; an exemption without a reason fails. Gaps not yet decided
   are in `scripts/scenario-tags-baseline.json`, a ratchet as ADR-052's:
   an entry a scenario or an exemption now covers must go
   (`lint:scenarios:baseline`), a new file has none.
3. **No unused steps** (`lint:scenarios:unused`, in `check`: it runs
   `bddgen export --unused-steps`, ~10 s). A step no scenario uses is what
   a deleted scenario left: bring the scenario back or delete the step on
   purpose.

The habits the checks can't see are in the scenario-writing skill ("Steps
that check what they say"): a `Then` asserts the value it names; a
fixture fails without the behaviour; "nothing happened" is asserted after
time passed; only what shows is measured.

## Alternatives

- **An ESLint rule for ignored step parameters**: it would need the step
  shape (`Given(pattern, (fixtures, …params))`) encoded in a custom rule;
  the script is smaller and also checks the feature files.
- **Matching step patterns to feature steps ourselves** to find unused
  steps in `check:fast`: outlines and cucumber expressions make that
  bddgen's job; its export is slower, so it runs in the full gate only.
- **Tags per scenario kind as a convention only**: that is what let 44
  files go without them.

## Consequences

- The audit's fixes: the route distances are exact (506, 894 blocks), the
  watchlist steps use the named item, the navigation Givens check the next
  stop, a route test moves the nearest stop, the stream test runs the clock
  past the poll interval, and ADR-058 is amended (Escape never leaves a
  view; a row's, a route stop's and a flip's map is the in-page Map view).
- Tagging touch scenarios `@touch` runs them on an emulated touch screen:
  the help's legend check measured hidden mouse-only rows and had to
  measure only visible ones.
- A new feature file fails the push until it has an error, touch and
  keyboard scenario.
