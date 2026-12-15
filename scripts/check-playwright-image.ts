/**
 * Fails when a workflow runs a Playwright Docker image of another release than the installed
 * Playwright (see playwright-image.ts). Part of `npm run lint:lockfile`.
 */
import { readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';

import { findPlaywrightImageDrift } from './playwright-image.js';

const WORKFLOWS = '.github/workflows';

const workflows = readdirSync(WORKFLOWS)
    .filter(name => name.endsWith('.yml') || name.endsWith('.yaml'))
    .map(name => {
        const file = path.posix.join(WORKFLOWS, name);
        return { path: file, text: readFileSync(file, 'utf8') };
    });
const problems = findPlaywrightImageDrift(JSON.parse(readFileSync('package-lock.json', 'utf8')), workflows);
for (const problem of problems) {
    console.error(problem);
}
if (problems.length > 0) {
    process.exitCode = 1;
} else {
    console.log('The Playwright image matches @playwright/test');
}
