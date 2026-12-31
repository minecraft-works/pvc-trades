/**
 * Runs ls-lint with the given arguments.
 *
 * Outside CI, Windows Smart App Control can refuse to execute ls-lint's native
 * binary (`Error: spawn UNKNOWN`). Then this skips ls-lint with a notice on
 * stdout, matching `scripts/run-oxlint.ts` (ADR-025). In CI the fallback never
 * applies: a binary that cannot spawn is an error.
 */
import { spawnSync } from 'node:child_process';
import path from 'node:path';

const LS_LINT_BIN = path.join('node_modules', '@ls-lint', 'ls-lint', 'bin', 'cli.js');
const BLOCKED_MESSAGE = 'Error: spawn UNKNOWN';

const result = spawnSync(process.execPath, [LS_LINT_BIN, ...process.argv.slice(2)], {
    encoding: 'utf8',
    stdio: ['inherit', 'inherit', 'pipe'],
});

if (result.stderr.includes(BLOCKED_MESSAGE) && process.env['CI'] === undefined) {
    console.log('ls-lint skipped: its native binary could not spawn (blocked by Windows Smart App Control?). CI enforces filename rules.');
} else {
    process.stderr.write(result.stderr);
    process.exitCode = result.status ?? 1;
}
