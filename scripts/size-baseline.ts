/**
 * Pure ratchet behind `npm run lint:size` (ADR-052): the size limits of every kind of file, and the
 * baseline of today's offenders, which may only shrink. A file or function over its limit must be
 * in the baseline and must not grow; an entry no longer needed (or smaller than listed) must go.
 */
import * as v from 'valibot';

import type { SourceSize } from './size-measure.js';

/** Lines of code allowed in a file and in one function; absent means no limit */
export interface SizeLimits {
    readonly file?: number;
    readonly function?: number;
}

/**
 * The limits by path, first match wins. Tests are exempt: a unit test, a step file or a test helper
 * is a list of cases, which reads better long than split; a spec's test may be 200 lines.
 */
const SIZE_RULES: readonly { readonly pattern: RegExp; readonly limits: SizeLimits }[] = [
    { pattern: /\.test\.ts$/, limits: {} },
    { pattern: /^(?:features|tests\/helpers)\//, limits: {} },
    { pattern: /^tests\/.*\.spec\.ts$/, limits: { function: 200 } },
    { pattern: /\.ts$/, limits: { file: 400, function: 75 } }
];

/** The baseline file: lines of each file and function allowed over the limit, by path */
export interface SizeBaseline {
    readonly files: Readonly<Record<string, number>>;
    readonly functions: Readonly<Record<string, Readonly<Record<string, number>>>>;
}

const Lines = v.pipe(v.number(), v.safeInteger(), v.gtValue(0));

/** Schema of the baseline file */
export const SizeBaselineSchema = v.strictObject({
    files: v.record(v.string(), Lines),
    functions: v.record(v.string(), v.record(v.string(), Lines))
});

/** A file or function over its limit; `name` is the function's, absent for the whole file */
export interface SizeOffender {
    readonly path: string;
    readonly name?: string;
    readonly line: number;
    readonly lines: number;
    readonly limit: number;
}

/** `new`: over the limit, not listed; `grown`/`shrunk`: not its listed size; `fixed`: listed, not over */
export type SizeProblemKind = 'new' | 'grown' | 'shrunk' | 'fixed';

/** What the ratchet reports */
export interface SizeProblem {
    readonly kind: SizeProblemKind;
    readonly path: string;
    readonly name?: string;
    readonly line?: number;
    readonly lines?: number;
    readonly limit?: number;
    readonly baseline?: number;
}

/**
 * The limits for a file.
 * @param path - Its path from the repository root, with `/`
 * @returns Its file and function limits (none for tests and non-TypeScript files)
 */
export function sizeLimitsFor(path: string): SizeLimits {
    return SIZE_RULES.find((rule) => rule.pattern.test(path))?.limits ?? {};
}

/**
 * The files and functions over their limits.
 * @param path - The file's path from the repository root, with `/`
 * @param size - Its measured size
 * @returns The file itself when it is too long, then each function that is
 */
export function findOffenders(path: string, size: SourceSize): SizeOffender[] {
    const limits = sizeLimitsFor(path);
    const offenders: SizeOffender[] = [];
    if (limits.file !== undefined && size.lines > limits.file) {
        offenders.push({ path, line: 1, lines: size.lines, limit: limits.file });
    }
    const functionLimit = limits.function;
    if (functionLimit !== undefined) {
        for (const function_ of size.functions) {
            if (function_.lines > functionLimit) {
                offenders.push({ path, name: function_.name, line: function_.line, lines: function_.lines, limit: functionLimit });
            }
        }
    }
    return offenders;
}

function baselineEntries(baseline: SizeBaseline): { path: string; name?: string; lines: number }[] {
    return [
        ...Object.entries(baseline.files).map(([path, lines]) => ({ path, lines })),
        ...Object.entries(baseline.functions).flatMap(([path, names]) =>
            Object.entries(names).map(([name, lines]) => ({ path, name, lines })))
    ];
}

function keyOf(entry: { readonly path: string; readonly name?: string }): string {
    return entry.name === undefined ? entry.path : `${entry.path}\n${entry.name}`;
}

function inBaseline(baseline: SizeBaseline, entry: { readonly path: string; readonly name?: string }): number | undefined {
    return entry.name === undefined ? baseline.files[entry.path] : baseline.functions[entry.path]?.[entry.name];
}

/**
 * Compares today's offenders with the baseline.
 * @param offenders - Every file and function over its limit
 * @param baseline - The committed baseline
 * @returns `new`: over the limit and not listed; `grown`: longer than listed; `shrunk`: shorter than
 *   listed (lower the entry); `fixed`: listed but no longer over the limit, renamed or removed
 */
export function compareWithBaseline(offenders: readonly SizeOffender[], baseline: SizeBaseline): SizeProblem[] {
    const problems: SizeProblem[] = [];
    for (const offender of offenders) {
        const allowed = inBaseline(baseline, offender);
        if (allowed === undefined) {
            problems.push({ ...offender, kind: 'new' });
        } else if (offender.lines !== allowed) {
            problems.push({ ...offender, kind: offender.lines > allowed ? 'grown' : 'shrunk', baseline: allowed });
        }
    }
    const current = new Set(offenders.map(keyOf));
    for (const entry of baselineEntries(baseline)) {
        if (!current.has(keyOf(entry))) {
            problems.push({ kind: 'fixed', path: entry.path, ...(entry.name !== undefined && { name: entry.name }), baseline: entry.lines });
        }
    }
    return problems;
}

/**
 * The baseline shrunk to today's offenders: shorter entries lowered, fixed ones dropped. It never
 * adds an entry or raises one, so a new or grown offender stays a failure.
 * @param offenders - Every file and function over its limit
 * @param baseline - The committed baseline
 * @returns The new baseline, keys sorted
 */
export function shrinkBaseline(offenders: readonly SizeOffender[], baseline: SizeBaseline): SizeBaseline {
    const files: Record<string, number> = {};
    const functions: Record<string, Record<string, number>> = {};
    const sorted = [...offenders].toSorted((a, b) => keyOf(a).localeCompare(keyOf(b)));
    for (const offender of sorted) {
        const allowed = inBaseline(baseline, offender);
        if (allowed === undefined) { continue; }
        const lines = Math.min(allowed, offender.lines);
        if (offender.name === undefined) {
            files[offender.path] = lines;
        } else {
            functions[offender.path] = { ...functions[offender.path], [offender.name]: lines };
        }
    }
    return { files, functions };
}

/**
 * One line for the console.
 * @param problem - A problem from compareWithBaseline()
 * @returns `path:line name: what is wrong and what to do`
 */
export function formatProblem(problem: SizeProblem): string {
    const where = problem.line === undefined ? problem.path : `${problem.path}:${String(problem.line)}`;
    const what = problem.name === undefined ? 'file' : `function ${problem.name}`;
    const lines = String(problem.lines);
    const baseline = String(problem.baseline);
    switch (problem.kind) {
        case 'new': {
            return `${where} ${what}: ${lines} lines, over the limit of ${String(problem.limit)}: split it`;
        }
        case 'grown': {
            return `${where} ${what}: ${lines} lines, grown from ${baseline} in the size baseline: split it`;
        }
        case 'shrunk': {
            return `${where} ${what}: ${lines} lines, down from ${baseline}: run npm run lint:size:baseline`;
        }
        case 'fixed': {
            return `${where} ${what}: in the size baseline (${baseline}) but no longer over the limit, renamed `
                + 'or removed: run npm run lint:size:baseline (move the entry by hand when renamed)';
        }
    }
}
