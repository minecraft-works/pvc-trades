/**
 * Small validators for the external data the first render reads: config.json,
 * the settings files next to it and the stores' saved values (ADR-039). They
 * check what the Valibot schemas checked, in a fraction of the bytes, so
 * Valibot stays out of the initial chunk; code loaded on demand, the workers
 * and the shop data validate with Valibot.
 *
 * A guard takes `unknown` and returns the validated value (objects rebuilt,
 * URLs trimmed) or `INVALID`; nothing throws. Call {@link validate} for the
 * value or undefined, and fall back on undefined.
 *
 * @module guards
 */

const INVALID: unique symbol = Symbol('invalid');

/** Validates unknown input: its value, or `INVALID` */
export type Guard<T> = (input: unknown) => T | typeof INVALID;

/** The value a guard returns when the input is valid */
export type GuardOutput<G> = G extends Guard<infer T> ? T : never;

type Shape = Readonly<Record<string, Guard<unknown>>>;

/** Keys whose guard can return undefined are optional, as in Valibot's `v.object()` */
type ObjectOutput<S extends Shape> = {
    [K in keyof S as undefined extends GuardOutput<S[K]> ? never : K]: GuardOutput<S[K]>
} & {
    [K in keyof S as undefined extends GuardOutput<S[K]> ? K : never]?: GuardOutput<S[K]>
};

/** Keys never copied from input: assigning them would change the new object's prototype */
const UNSAFE_KEYS: ReadonlySet<string> = new Set(['__proto__', 'prototype', 'constructor']);

/**
 * Validate external data
 * @param guard - What the data must be
 * @param input - The data, e.g. from `response.json()` or `JSON.parse()`
 * @returns The validated value, or undefined when it does not match
 *
 * @example
 * const blocks = validate(g.array(g.string), await response.json()) ?? DEFAULT_BLOCKS;
 */
export function validate<T>(guard: Guard<T>, input: unknown): T | undefined {
    try {
        const output = guard(input);
        return output === INVALID ? undefined : output;
    } catch {
        // A guard does not throw; should one ever, the data is as unusable as invalid data
        return undefined;
    }
}

function isValid<T>(value: T | typeof INVALID): value is T {
    return value !== INVALID;
}

/**
 * A string
 * @param input - Any value
 * @returns The string, or INVALID
 */
export function string(input: unknown): string | typeof INVALID {
    return typeof input === 'string' ? input : INVALID;
}

/**
 * A number, not NaN (Infinity passes, as with `v.number()`)
 * @param input - Any value
 * @returns The number, or INVALID
 */
export function number(input: unknown): number | typeof INVALID {
    return typeof input === 'number' && !Number.isNaN(input) ? input : INVALID;
}

/**
 * True or false
 * @param input - Any value
 * @returns The boolean, or INVALID
 */
export function boolean(input: unknown): boolean | typeof INVALID {
    return typeof input === 'boolean' ? input : INVALID;
}

/**
 * An absolute URL
 * @param input - Any value
 * @returns The URL, trimmed, or INVALID
 */
export function url(input: unknown): string | typeof INVALID {
    const trimmed = typeof input === 'string' ? input.trim() : '';
    return isAbsoluteUrl(trimmed) ? trimmed : INVALID;
}

/**
 * Whether text is an absolute URL. `URL.canParse()` is newer than the
 * browsers the app supports (Safari 17, Chrome 120), so without it the URL is
 * parsed, as Valibot's `v.url()` does.
 * @param text - Any text
 * @returns True when `new URL(text)` succeeds
 */
export function isAbsoluteUrl(text: string): boolean {
    const api: { canParse?: (url: string) => boolean } = URL;
    if (api.canParse) { return api.canParse(text); }
    try {
        return new URL(text).href !== '';
    } catch {
        return false;
    }
}

/**
 * A value that also passes a test
 * @param guard - The value's type
 * @param test - The extra requirement
 * @returns Guard of values that pass both
 */
function refine<T>(guard: Guard<T>, test: (value: T) => boolean): Guard<T> {
    return (input) => {
        const value = guard(input);
        return isValid(value) && test(value) ? value : INVALID;
    };
}

/** A string of at least one character */
export const nonEmptyString = refine(string, (value) => value.length > 0);

/** A number above 0 */
export const positiveNumber = refine(number, (value) => value > 0);

/** A safe integer above 0 */
export const positiveInteger = refine(number, (value) => Number.isSafeInteger(value) && value > 0);

/** A safe integer of 0 or more */
export const nonNegativeInteger = refine(number, (value) => Number.isSafeInteger(value) && value >= 0);

/**
 * A value that may be missing
 * @param guard - What the value must be when present
 * @returns Guard that also accepts undefined (an object then leaves the key out)
 */
export function optional<T>(guard: Guard<T>): Guard<T | undefined>;
/**
 * A value that may be missing, with a default
 * @param guard - What the value must be when present
 * @param fallback - The value when missing
 * @returns Guard that gives the fallback for undefined
 */
export function optional<T>(guard: Guard<T>, fallback: T): Guard<T>;
export function optional<T>(guard: Guard<T>, fallback?: T): Guard<T | undefined> {
    return (input) => input === undefined ? fallback : guard(input);
}

/**
 * An array whose items all pass
 * @param item - What each item must be
 * @returns Guard of a new array of the validated items
 */
export function array<T>(item: Guard<T>): Guard<T[]> {
    return (input) => {
        const output: T[] = [];
        const valid = Array.isArray(input) && input.every((entry) => {
            const value = item(entry);
            if (isValid(value)) { output.push(value); }
            return isValid(value);
        });
        return valid ? output : INVALID;
    };
}

function isObject(input: unknown): input is Readonly<Record<string, unknown>> {
    return typeof input === 'object' && input !== null && !Array.isArray(input);
}

/**
 * Own keys that are safe to copy into a new object
 * @param input - An object
 * @returns Its keys but those that would change a new object's prototype
 */
function safeKeys(input: Readonly<Record<string, unknown>>): readonly string[] {
    return Object.keys(input).filter((key) => !UNSAFE_KEYS.has(key));
}

/**
 * Validate keys of an object into `output`
 * @param input - The object
 * @param guards - Each key with what its value must be
 * @param output - Receives the validated values; a key whose value is undefined is left out
 * @returns Whether every key passed
 */
function fill<T>(input: Readonly<Record<string, unknown>>, guards: readonly (readonly [string, Guard<T>])[], output: Record<string, T>): boolean {
    return guards.every(([key, guard]) => {
        const value = guard(input[key]);
        if (isValid(value) && value !== undefined) { output[key] = value; }
        return isValid(value);
    });
}

/**
 * An object whose values all pass, keyed by any string (Valibot's `v.record(v.string(), …)`)
 * @param value - What each value must be
 * @returns Guard of a new object of the validated values
 */
export function record<T>(value: Guard<T>): Guard<Readonly<Record<string, T>>> {
    return (input) => {
        const output: Record<string, T> = {};
        return isObject(input) && fill(input, safeKeys(input).map((key) => [key, value] as const), output) ? output : INVALID;
    };
}

/**
 * Validate the shape's keys of an object into `output`
 * @param shape - Guard of each key
 * @param input - The object
 * @param output - Receives the validated values; a key whose value is undefined is left out
 * @returns Whether every key passed: `output` then holds the shape's keys with their validated values
 */
function fillShape<S extends Shape>(shape: S, input: Readonly<Record<string, unknown>>, output: Record<string, unknown>): output is ObjectOutput<S> {
    return fill(input, Object.entries(shape), output);
}

/**
 * An object with these keys (not an array); other keys are dropped
 * @param shape - Guard of each key
 * @returns Guard of a new object with the validated keys
 */
export function object<S extends Shape>(shape: S): Guard<ObjectOutput<S>> {
    return (input) => {
        const output = {};
        return isObject(input) && fillShape(shape, input, output) ? output : INVALID;
    };
}

/**
 * An object with these keys (not an array); other keys are kept, so values another version saved survive
 * @param shape - Guard of each key
 * @returns Guard of a new object with the validated keys and the others as they were
 */
export function looseObject<S extends Shape>(shape: S): Guard<ObjectOutput<S> & Record<string, unknown>> {
    return (input) => {
        const output: Record<string, unknown> = isObject(input) ? Object.fromEntries(safeKeys(input).map((key) => [key, input[key]])) : {};
        return isObject(input) && fillShape(shape, input, output) ? output : INVALID;
    };
}