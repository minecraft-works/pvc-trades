/**
 * Keeps the scenarios honest (scripts/scenario-checks.ts): fails on a step
 * definition that ignores a parameter or does nothing, on a feature file that
 * lacks an `@error`, `@touch` or `@keyboard` scenario and is not in
 * scripts/scenario-tags-baseline.json (which may only shrink), and, with
 * `--unused`, on a step definition no scenario uses. `--shrink` rewrites the
 * baseline without the entries a scenario covers now. Run by
 * `npm run lint:scenarios` (`lint:scenarios:unused` in `npm run check`).
 */
import { spawnSync } from 'node:child_process';
import { readdirSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';

import * as v from 'valibot';

import { compareTags, findStepProblems, missingTags, parseUnusedSteps, REQUIRED_TAGS, type RequiredTag, shrinkTags, type TagReport, unexplainedExemptions } from './scenario-checks.js';

const FEATURES = 'features';
const STEPS = 'features/steps';
const BASELINE_FILE = 'scripts/scenario-tags-baseline.json';

const Baseline = v.record(v.string(), v.array(v.picklist(REQUIRED_TAGS)));

const baseline = v.safeParse(Baseline, JSON.parse(readFileSync(BASELINE_FILE, 'utf8')));
if (!baseline.success) {
    console.error(`${BASELINE_FILE} must map feature files to the tags they lack: ${REQUIRED_TAGS.join(', ')}`);
    process.exit(1);
}

let failed = false;

for (const file of readdirSync(STEPS).filter(name => name.endsWith('.ts')).toSorted((a, b) => a.localeCompare(b))) {
    const where = path.posix.join(STEPS, file);
    for (const { line, step, problem } of findStepProblems(readFileSync(where, 'utf8'))) {
        console.error(`${where}:${String(line)} ${step} ${problem}: check it, or say less in the sentence`);
        failed = true;
    }
}

const featureFiles = readdirSync(FEATURES).filter(name => name.endsWith('.feature')).toSorted((a, b) => a.localeCompare(b));

for (const file of featureFiles) {
    for (const tag of unexplainedExemptions(readFileSync(path.join(FEATURES, file), 'utf8'))) {
        console.error(`features/${file}: @${tag} needs a comment "# @${tag}: <why the feature has no such scenario>" above its Feature line (only @no-${REQUIRED_TAGS.join(', @no-')})`);
        failed = true;
    }
}

const found: TagReport = Object.fromEntries(featureFiles
    .map((file): [string, RequiredTag[]] => [file, missingTags(readFileSync(path.join(FEATURES, file), 'utf8'))])
    .filter(([, tags]) => tags.length > 0));

if (process.argv.includes('--shrink')) {
    writeFileSync(BASELINE_FILE, `${JSON.stringify(shrinkTags(found, baseline.output), undefined, 2)}\n`);
    console.log(`${BASELINE_FILE} shrunk`);
} else {
    const { missing, stale } = compareTags(found, baseline.output);
    for (const entry of missing) {
        console.error(`features/${entry}: add a scenario with that tag (AGENTS.md, Definition of done)`);
    }
    for (const entry of stale) {
        console.error(`${entry}: delete it from ${BASELINE_FILE} (npm run lint:scenarios:baseline)`);
    }
    failed ||= missing.length > 0 || stale.length > 0;
}

if (process.argv.includes('--unused')) {
    const bddgen = spawnSync(process.execPath, ['node_modules/playwright-bdd/dist/cli/index.js', 'export', '--unused-steps'], { encoding: 'utf8' });
    const unused = parseUnusedSteps(`${bddgen.stdout}${bddgen.stderr}`);
    if (unused === undefined) {
        console.error(`bddgen export failed:\n${bddgen.stderr}`);
        failed = true;
    }
    for (const row of unused ?? []) {
        console.error(`Unused step ${row}: a scenario that used it is gone; delete it or bring the scenario back`);
        failed = true;
    }
}

if (failed) {
    process.exitCode = 1;
} else {
    const letOff = Object.values(baseline.output).reduce((sum, tags) => sum + tags.length, 0);
    console.log(`Scenarios: ok (${String(letOff)} missing tags still in the baseline)`);
}
