/**
 * Fails when `@oxc-parser/binding-wasm32-wasi` does not match the installed oxc-parser exactly
 * (see wasm-binding-drift.ts). Part of `npm run lint:lockfile`.
 */
import { readFileSync } from 'node:fs';

import { findWasmBindingDrift, WASM_BINDING } from './wasm-binding-drift.js';

const problems = findWasmBindingDrift(JSON.parse(readFileSync('package.json', 'utf8')), JSON.parse(readFileSync('package-lock.json', 'utf8')));
for (const problem of problems) {
    console.error(problem);
}
if (problems.length > 0) {
    process.exitCode = 1;
} else {
    console.log(`${WASM_BINDING} matches oxc-parser`);
}
