/**
 * Pure rules behind `npm run lint:parse-safety`: external data is validated
 * with Valibot's `v.safeParse()` (or, in the initial chunk, a guard's
 * `validate()`) and a fallback, never with the throwing `parse()`,
 * `parseAsync()`, `parser()` or `parserAsync()`, and never trusted by asserting
 * the type of parsed JSON (ADR-039).
 */

const THROWING_CALL = /(?<![\w$])(?:(?<receiver>[\w$]+)\s*\.\s*)?(?:parse|parseAsync|parser|parserAsync)\s*\(/g;

/** Built-ins whose `parse()` is not schema validation */
const SAFE_RECEIVERS = new Set(['JSON', 'Date']);

const IGNORE_MARKER = '// parse-safety-ignore';

/**
 * Whether a line of production code calls a throwing parse function
 * @param line - One source line
 * @returns True for `v.parse(…)`, `parse(…)`, `schema.parse(…)`, `v.parser(…)` and their async forms;
 *   false for `v.safeParse(…)`, `JSON.parse(…)`, `Date.parse(…)` and lines marked `// parse-safety-ignore`
 */
export function hasUnsafeParse(line: string): boolean {
    if (line.includes(IGNORE_MARKER)) { return false; }
    for (const match of line.matchAll(THROWING_CALL)) {
        const receiver = match.groups?.['receiver'];
        const isDefinition = /\bfunction\s*$/.test(line.slice(0, match.index));
        if (!isDefinition && (receiver === undefined || !SAFE_RECEIVERS.has(receiver))) { return true; }
    }
    return false;
}

/** Parsed JSON (`JSON.parse(…)`, `response.json()`) asserted to a type other than `unknown` */
const ASSERTED_JSON = /(?:JSON\s*\.\s*parse\s*\(.*\)|\.json\s*\(\s*\))\s*(?:\)\s*)?as\s+(?!unknown\b)/;

/**
 * Whether a line of production code trusts the shape of parsed JSON by asserting its type
 * @param line - One source line
 * @returns True for `JSON.parse(text) as Config` and `(await response.json()) as Config`; false for
 *   `as unknown`, a parse without an assertion and lines marked `// parse-safety-ignore`
 */
export function hasAssertedJson(line: string): boolean {
    return !line.includes(IGNORE_MARKER) && ASSERTED_JSON.test(line);
}
