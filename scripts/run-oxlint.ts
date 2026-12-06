/**
 * Runs oxlint with the given arguments.
 *
 * Outside CI, an operating system policy (e.g. Windows Smart App Control) can refuse to load
 * oxlint's native binary. Then this skips oxlint with a warning, and eslint.config.js keeps
 * oxlint's rules switched on in ESLint, so no rule goes unchecked (ADR-025). In CI a binary
 * that cannot load is an error.
 */
import { spawnSync } from 'node:child_process';
import path from 'node:path';

const OXLINT_BIN = path.join('node_modules', 'oxlint', 'bin', 'oxlint');
const BLOCKED_MESSAGE = 'Cannot find native binding';

const result = spawnSync(process.execPath, [OXLINT_BIN, ...process.argv.slice(2)], {
    encoding: 'utf8',
    stdio: ['inherit', 'inherit', 'pipe'],
});

// exitCode rather than process.exit(): exiting at once can drop output still on its way to a pipe
if (result.stderr.includes(BLOCKED_MESSAGE) && process.env['CI'] === undefined) {
    // stdout, not stderr: Windows PowerShell turns any stderr line of a native command into an
    // error record, so a skip that exits 0 still looked like a failure there
    console.log('oxlint skipped: its native binary could not load (blocked by the OS?). ESLint enforces its rules instead.');
} else {
    process.stderr.write(result.stderr);
    process.exitCode = result.status ?? 1;
}
