# ADR-039: Valibot for Runtime Validation

## Status
**Implemented** - 2026-12. Supersedes ADR-006 (zod, later zod/mini).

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
