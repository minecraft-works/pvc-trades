/**
 * Runs knip with the given arguments (such as --fix).
 *
 * Outside CI, Windows Smart App Control can refuse oxc-parser's unsigned native binding, which knip
 * parses with. oxc-parser's loader then uses `@oxc-parser/binding-wasm32-wasi` (a devDependency
 * pinned to oxc-parser's version, scripts/check-wasm-binding.ts) on its own, with the same results.
 * This says so in one line instead of Node's WASI ExperimentalWarning on stderr (ADR-025).
 */
import { spawnSync } from 'node:child_process';
import path from 'node:path';

import { isOxcParserBlockedHere } from './oxc-parser-blocked.js';

const KNIP_BIN = path.join('node_modules', 'knip', 'bin', 'knip.js');

const parserBlocked = isOxcParserBlockedHere();
if (parserBlocked) {
    // stdout, not stderr: Windows PowerShell turns any stderr line of a native command into an error record
    console.log("oxc-parser's native binding is blocked by Windows Smart App Control: knip runs on its WebAssembly build");
}

const result = spawnSync(process.execPath, [...(parserBlocked ? ['--disable-warning=ExperimentalWarning'] : []), KNIP_BIN, ...process.argv.slice(2)], {
    stdio: 'inherit',
});
process.exitCode = result.status ?? 1;
