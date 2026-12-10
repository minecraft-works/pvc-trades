/**
 * Runs oxlint with the given arguments (oxlint options such as --fix, and files).
 *
 * Outside CI, an operating system policy (e.g. Windows Smart App Control) can refuse to load
 * oxlint's native binary. Then this skips oxlint with a warning, and eslint.config.js keeps
 * oxlint's rules switched on in ESLint, so no rule goes unchecked (ADR-025).
 *
 * When Windows Smart App Control blocks only tsgolint, which runs oxlint's type-aware rules (see
 * tsgolint-blocked.ts), oxlint runs without them and ESLint checks exactly those rules instead.
 * In CI neither fallback applies: a binary that cannot load is an error.
 */
import { spawnSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import path from 'node:path';

import * as v from 'valibot';

import { lintTypeAwareRulesInEslint } from './eslint-type-aware.js';
import { isTsgolintBlockedHere } from './tsgolint-blocked.js';

const OXLINT_BIN = path.join('node_modules', 'oxlint', 'bin', 'oxlint');
const BLOCKED_MESSAGE = 'Cannot find native binding';
/** .oxlintrc.json without options.typeAware (oxlint has no command line option to turn it off) */
const NO_TYPE_AWARE_CONFIG = '.oxlintrc.no-type-aware.json';
const IgnorePatternsSchema = v.looseObject({ ignorePatterns: v.optional(v.array(v.string()), []) });

/**
 * oxlint options for a run without tsgolint: `extends` does not carry over the ignore patterns.
 * @returns The config and ignore pattern options
 */
function noTypeAwareOptions(): string[] {
    const parsed = v.safeParse(IgnorePatternsSchema, JSON.parse(readFileSync('.oxlintrc.json', 'utf8')));
    const ignorePatterns = parsed.success ? parsed.output.ignorePatterns : [];
    return ['-c', NO_TYPE_AWARE_CONFIG, ...ignorePatterns.map((pattern) => `--ignore-pattern=${pattern}`)];
}

const oxlintArguments = process.argv.slice(2);
const tsgolintBlocked = isTsgolintBlockedHere();
if (tsgolintBlocked) {
    // stdout, not stderr: Windows PowerShell turns any stderr line of a native command into an
    // error record, so a warning on a run that exits 0 still looked like a failure there
    console.log('tsgolint is blocked by Windows Smart App Control: type-aware oxlint rules are checked by ESLint instead (CI runs them in oxlint)');
}

const result = spawnSync(process.execPath, [OXLINT_BIN, ...(tsgolintBlocked ? noTypeAwareOptions() : []), ...oxlintArguments], {
    encoding: 'utf8',
    stdio: ['inherit', 'inherit', 'pipe'],
});

// exitCode rather than process.exit(): exiting at once can drop output still on its way to a pipe
if (result.stderr.includes(BLOCKED_MESSAGE) && process.env['CI'] === undefined) {
    console.log('oxlint skipped: its native binary could not load (blocked by the OS?). ESLint enforces its rules instead.');
} else {
    process.stderr.write(result.stderr);
    process.exitCode = result.status ?? 1;
    const files = oxlintArguments.filter((argument) => !argument.startsWith('-'));
    if (tsgolintBlocked && !(await lintTypeAwareRulesInEslint(files, oxlintArguments.includes('--fix')))) {
        process.exitCode = 1;
    }
}
