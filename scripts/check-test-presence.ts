/**
 * Fails when a source file that unit tests answer for has no `*.test.ts`
 * next to it and is not in scripts/test-presence-baseline.json, or when the
 * baseline lists a file that no longer belongs there (ADR-053). Run by
 * `npm run lint:tests`.
 */
import { readFileSync } from 'node:fs';

import * as v from 'valibot';

import { listSourceFiles, testFileFor } from './test-convention.js';
import { checkTestPresence, isDeclarationOnlyModule } from './test-presence.js';

const BASELINE_FILE = 'scripts/test-presence-baseline.json';

const baseline = v.safeParse(v.array(v.string()), JSON.parse(readFileSync(BASELINE_FILE, 'utf8')));
if (!baseline.success) {
    console.error(`${BASELINE_FILE} must be a list of paths`);
    process.exit(1);
}

const report = checkTestPresence({
    files: listSourceFiles('.'),
    baseline: baseline.output,
    isDeclarationOnly: file => isDeclarationOnlyModule(readFileSync(file, 'utf8')),
});

for (const file of report.missing) {
    console.error(`${file}: add ${testFileFor(file)} (pure and Worker code needs a unit test), `
        + 'or name a DOM module *-view.ts (scripts/test-convention.ts)');
}
for (const file of report.stale) {
    console.error(`${file}: delete it from ${BASELINE_FILE} (it has a test now, is gone, or needs none)`);
}
if (report.missing.length > 0 || report.stale.length > 0) {
    process.exitCode = 1;
} else {
    console.log(`Test presence: ok (${baseline.output.length} files still without a test in the baseline)`);
}
