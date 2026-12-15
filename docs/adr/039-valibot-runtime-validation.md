# ADR-039: Valibot for Runtime Validation

## Status
**Implemented** - 2026-12. Supersedes ADR-006 (zod, later zod/mini).
Amended 2026-12-15: the initial chunk validates with small guards
(`src/guards.ts`) instead, so Valibot is only in lazy chunks.

## Context

External data is `unknown` until a schema has validated it (ADR-006): the
shop feed, `config.json` and the other static files, the players stream, the
history Worker's answers, localStorage and cart links. The schemas used
`zod/mini`, the tree-shakeable form of zod (ADR-021).

In December 2026 the initial chunk was 58.96 kB brotli against a 59 kB
budget, and zod/mini was the largest dependency in it: ~27 kB minified
(~7 kB gzip), mostly its shared core (`zod/v4/core/schemas.js` 13 kB,
`util.js` 4.4 kB, `mini/schemas.js` 2.5 kB, `checks.js` 2.4 kB). zod/mini
tree-shakes its modifiers, but every schema type is built on one core class
system that stays whole. The shop data worker (ADR-032) carried a second
copy.

Valibot builds each schema and check from a small standalone function, so a
bundle only holds the ones it uses; published 2026 comparisons put typical
schemas at ~1.4–1.9 kB gzip, against ~6.9 kB for zod/mini. Its types infer
like zod's, it has loose objects, defaults and `safeParse` with a
discriminated result, and it has no dependencies.

## Decision

Validate with **Valibot** (`import * as v from 'valibot'`), with the rule of
ADR-006 unchanged: always `v.safeParse()` with a fallback, never the throwing
`v.parse()`, `v.parseAsync()`, `v.parser()` or `v.parserAsync()`.
`npm run lint:parse-safety` (`scripts/check-parse-safety.ts`, rule in
`scripts/parse-safety.ts`) fails on those in `src/`.

```typescript
const parsed = v.safeParse(AppConfigSchema, data);
if (!parsed.success) { return DEFAULT_CONFIG; }
return parsed.output;
```

| zod/mini | Valibot |
|----------|---------|
| `import { z } from 'zod/mini'` | `import * as v from 'valibot'` |
| `Schema.safeParse(x)` → `.data`, `.error` | `v.safeParse(Schema, x)` → `.output`, `.issues` (`v.summarize()` for a message) |
| `z.infer<typeof S>` | `v.InferOutput<typeof S>` |
| `z.ZodMiniType<T>` | `v.GenericSchema<unknown, T>` |
| `z.optional(x)` | `v.optional(x)` |
| `z._default(x, value)` | `v.optional(x, value)` |
| `z.looseObject({...})` | `v.looseObject({...})` |
| `z.tuple([...])` | `v.strictTuple([...])` (`v.tuple` drops extra items instead of failing) |
| `z.int().check(z.positive())` | `v.pipe(v.number(), v.safeInteger(), v.gtValue(0))` |
| `z.int().check(z.nonnegative())` | `v.pipe(v.number(), v.safeInteger(), v.minValue(0))` |
| `z.number().check(z.gte(a), z.lte(b))` | `v.pipe(v.number(), v.minValue(a), v.maxValue(b))` |
| `z.string().check(z.minLength(1))` | `v.pipe(v.string(), v.minLength(1))` |
| `z.url()` | `v.pipe(v.string(), v.trim(), v.url())` |

`z.object`, `z.record`, `z.array`, `z.nullable`, `z.literal`, `z.unknown`,
`z.string`, `z.number` and `z.boolean` have Valibot functions of the same
name. Like zod, `v.object` drops unknown keys and `v.looseObject` keeps
them.

## Consequences

- Initial chunk: 200.84 → 182.55 kB minified, 68.94 → 62.80 kB gzip,
  58.96 → 53.72 kB brotli (−5.2 kB). The shop data worker chunk:
  49.7 → 32.3 kB minified.
- Two edge cases are accepted where Valibot is more lenient than zod, to keep
  the schemas as small as they are:
  - `v.number()` accepts `Infinity` (zod rejects it). JSON only yields it for
    an out-of-range literal such as `1e999`.
  - `v.object()` and `v.looseObject()` accept an array that happens to carry
    the required keys (zod rejects arrays). JSON arrays never carry named
    keys, so this only matters for objects with all-optional keys (the
    trends' `windows`).
- A default (`v.optional(x, [])`) is one shared value, not a fresh copy per
  parse as in zod: treat parsed output as read-only (it is).
- `.parse()` and `.safeParse()` methods no longer exist on schemas; the
  functions take the schema as their first argument.

## Amendment (2026-12-15): guards for the initial chunk

Valibot is one module (`valibot/dist/index.mjs`). A bundler assigns a
module to one chunk, so every Valibot function any lazy chunk used (sync,
map art, history, share links: `variant`, `picklist`, `regex`,
`strictTuple`, …) sat in the initial chunk, next to the few the first render
needs: 11.1 kB minified of a 132 kB initial chunk. Tree-shaking works per
export, but only across the whole build, not per chunk; a second copy of
Valibot for the initial modules (tried with a resolver plugin) still left
7.3 kB, as each Valibot function carries its schema object, issue reporting
and Standard Schema properties.

The initial chunk validates few inputs: `config.json`, the three settings
files next to it (`core_currencies.json`, `block_conversions.json`,
`trade_conversions.json`) and the saved cart, watchlist and route progress.
They are now checked with `src/guards.ts`: a guard per type
(`g.string`, `g.number`, `g.boolean`, `g.url`, `g.positiveInteger`, …) and
combinators that mirror Valibot's (`g.object`, `g.looseObject`, `g.array`,
`g.record`, `g.optional(x)`, `g.optional(x, fallback)`), each
returning the validated value or `INVALID`, never throwing.
`g.validate(guard, data)` gives the value or undefined: the same fallback
rule as `v.safeParse()`.

```typescript
export const AppConfigGuard = g.object({
    dataUrl: g.nonEmptyString,
    dataRefreshMs: g.optional(g.positiveInteger, 60_000),
    historyUrl: g.optional(g.url),
});
export type AppConfig = g.GuardOutput<typeof AppConfigGuard>;

const config = g.validate(AppConfigGuard, await response.json());
if (!config) { return DEFAULT_CONFIG; }
```

They keep Valibot's semantics where the schemas relied on them: `object`
drops unknown keys and `looseObject` keeps them, `optional` without a
fallback leaves the key out, `url` trims and needs an absolute URL
(`URL.canParse` where the browser has it, else `new URL`, as Valibot does:
Safari 16 and Chrome before 120 lack it), numbers reject NaN, and
`g.validate` turns an unexpected throw into undefined. They are stricter in two places:
objects reject arrays, and `__proto__`, `prototype` and `constructor` are
never copied. Outputs are new objects; a record is `Readonly`.

Rules:

- Code in the initial chunk validates with the guards; everything loaded on
  demand, the workers (the shop data in the shop data worker) and the
  contracts keep Valibot. The scripts read the app's own files with the
  app's guards (`scripts/pipeline/pipeline-settings.ts`). Valibot is then
  only in lazy chunks; Rolldown puts it in a shared `valibot` chunk, which
  the preload map loads together with the chunk that needs it.
- A new input of the first render gets a guard (add a guard or combinator
  to `guards.ts` only when it is reused, with a test in `guards.test.ts`); a
  guard never trusts shape (no type assertions on its input).
- `npm run lint:parse-safety` also fails on parsed JSON asserted to a type
  (`JSON.parse(text) as Config`, `(await response.json()) as Config`):
  external data is `unknown` until `v.safeParse()` or `g.validate()` has
  checked it.
- The size budget of the initial chunk catches Valibot coming back (it
  would add ~11 kB minified, ~3 kB brotli).

Diagnostics are coarser: a guard says that the data does not match, not
where; the console says which file was rejected, and the unit tests check
the files in `public/` against their guards.

The initial chunk went from 39.68 to 37.82 kB brotli (132.0 → 121.6 kB
minified, guards included); Valibot is a 2.33 kB brotli lazy chunk.
