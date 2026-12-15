/**
 * `npm run lint:size` (ADR-052): fails when a file or function passes its size limit without being
 * in `.size-baseline.json`, grows past its entry, or no longer needs its entry. The limits live in
 * size-baseline.ts; no linter checks them. `npm run lint:size:baseline` (`--shrink`) lowers and
 * drops entries to match the code, and never adds one. No offenders left: no file (a missing file is
 * an empty baseline).
 */
import { readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import path from 'node:path';

import * as v from 'valibot';

import {
    compareWithBaseline,
    findOffenders,
    formatProblem,
    shrinkBaseline,
    type SizeBaseline,
    SizeBaselineSchema,
    sizeLimitsFor,
    type SizeOffender} from './size-baseline.js';
import { measureSource } from './size-measure.js';

const BASELINE_FILE = '.size-baseline.json';
const ROOTS = ['src', 'workers', 'tools', 'scripts', 'tests', 'features'];

function listTypeScript(directory: string): string[] {
    return readdirSync(directory, { withFileTypes: true }).flatMap((entry) => {
        const full = path.posix.join(directory, entry.name);
        if (entry.isDirectory()) { return entry.name === 'node_modules' ? [] : listTypeScript(full); }
        return entry.name.endsWith('.ts') ? [full] : [];
    });
}

function readBaseline(): SizeBaseline {
    let text: string;
    try {
        text = readFileSync(BASELINE_FILE, 'utf8');
    } catch {
        return { files: {}, functions: {} };
    }
    const parsed = v.safeParse(SizeBaselineSchema, JSON.parse(text));
    if (!parsed.success) {
        throw new Error(`${BASELINE_FILE} is not in the expected format: ${v.summarize(parsed.issues)}`);
    }
    return parsed.output;
}

const offenders: SizeOffender[] = [];
let measured = 0;
for (const file of ROOTS.flatMap(listTypeScript)) {
    const limits = sizeLimitsFor(file);
    if (limits.file === undefined && limits.function === undefined) { continue; }
    measured++;
    offenders.push(...findOffenders(file, measureSource(file, readFileSync(file, 'utf8'))));
}

let baseline = readBaseline();
if (process.argv.includes('--shrink')) {
    baseline = shrinkBaseline(offenders, baseline);
    if (Object.keys(baseline.files).length === 0 && Object.keys(baseline.functions).length === 0) {
        rmSync(BASELINE_FILE, { force: true });
    } else {
        writeFileSync(BASELINE_FILE, `${JSON.stringify(baseline, undefined, 2)}\n`);
    }
    console.log(`${BASELINE_FILE} shrunk to today's sizes`);
}

const problems = compareWithBaseline(offenders, baseline);
for (const problem of problems) {
    console.error(formatProblem(problem));
}
if (problems.length > 0) {
    process.exitCode = 1;
} else {
    console.log(offenders.length === 0
        ? `${String(measured)} files measured; none over the size limit`
        : `${String(measured)} files measured; ${String(offenders.length)} over the size limit, all in ${BASELINE_FILE}`);
}
