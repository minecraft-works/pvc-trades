/**
 * Checks that production code validates with Valibot's v.safeParse() and never
 * with a throwing parse(), parseAsync(), parser() or parserAsync() (ADR-039).
 * Scans the src/ directory, excluding test files.
 * Exit code 1 if unsafe calls are found.
 */
import { readdirSync, readFileSync, statSync } from 'node:fs';
import path from 'node:path';

import { hasUnsafeParse } from './parse-safety.js';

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
let found = false;

for (const filePath of files) {
    const lines = readFileSync(filePath, 'utf8').split('\n');
    for (const [index, line] of lines.entries()) {
        if (hasUnsafeParse(line)) {
            console.error(`${filePath}:${String(index + 1)}: ${line.trim()}`);
            found = true;
        }
    }
}

if (found) {
    console.error('\nA throwing parse() found in production code: use v.safeParse() with a fallback instead');
    process.exit(1);
}
console.log('No unsafe parse() calls found');
