/**
 * Checks that production code validates external data with Valibot's v.safeParse() (or a guard's
 * validate() in the initial chunk), never with a throwing parse(), parseAsync(), parser() or
 * parserAsync(), and never trusts parsed JSON by asserting its type (ADR-039).
 * Scans the src/ directory, excluding test files.
 * Exit code 1 if unsafe calls are found.
 */
import { readdirSync, readFileSync, statSync } from 'node:fs';
import path from 'node:path';

import { hasAssertedJson, hasUnsafeParse } from './parse-safety.js';

function walkDirectory(directory: string, results: string[] = []): string[] {
    for (const entry of readdirSync(directory)) {
        const fullPath = path.join(directory, entry);
        if (statSync(fullPath).isDirectory() && !entry.includes('node_modules')) {
            walkDirectory(fullPath, results);
        } else if (path.extname(fullPath) === '.ts' && !fullPath.includes('.test.')) {
            results.push(fullPath);
        }
    }
    return results;
}

const files = walkDirectory('src');
let unsafeParse = false;
let assertedJson = false;

for (const filePath of files) {
    const lines = readFileSync(filePath, 'utf8').split('\n');
    for (const [index, line] of lines.entries()) {
        const unsafe = hasUnsafeParse(line);
        const asserted = hasAssertedJson(line);
        if (unsafe || asserted) {
            console.error(`${filePath}:${String(index + 1)}: ${line.trim()}`);
        }
        unsafeParse ||= unsafe;
        assertedJson ||= asserted;
    }
}

if (unsafeParse) {
    console.error('\nA throwing parse() found in production code: use v.safeParse() with a fallback instead');
}
if (assertedJson) {
    console.error('\nParsed JSON asserted to a type: it is unknown until v.safeParse() or validate() checked it');
}
if (unsafeParse || assertedJson) {
    process.exit(1);
}
console.log('No unsafe parse() calls or asserted JSON found');