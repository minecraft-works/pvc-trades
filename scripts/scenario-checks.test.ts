import { describe, expect, test } from 'vitest';

import { compareTags, findStepProblems, missingTags, parseUnusedSteps, shrinkTags, unexplainedExemptions } from './scenario-checks.js';

describe('findStepProblems', () => {
    test('finds a step that ignores a parameter its sentence gives', () => {
        const source = [
            "Then('the distance should be {int} blocks', async ({ page }, _distance: number) => {",
            "    await expect(page.locator('#nav-timeline')).toBeVisible();",
            '});',
        ].join('\n');
        expect(findStepProblems(source)).toEqual([{ line: 1, step: "'the distance should be {int} blocks'", problem: 'ignores its parameter _distance' }]);
    });

    test('finds a step that only documents, in every way a pattern is written', () => {
        const source = [
            "Given('the next shop is in the nether', async () => {",
            '    // Set up by the previous step',
            '});',
            'Given(String.raw`the next shop is at \\({int}, {int})`, async ({}, x: number, z: number) => {',
            '    /* the mock data */',
            '});',
            String.raw`When(/^(\d+) hours? pass$/, ({ page }, hours: string) => { void page; void hours; });`,
        ].join('\n');
        expect(findStepProblems(source).map(({ line, problem }) => ({ line, problem }))).toEqual([
            { line: 1, problem: 'does nothing: it only documents what the scenario says' },
            { line: 4, problem: 'does nothing: it only documents what the scenario says' },
        ]);
    });

    test('accepts steps that use their parameters, with nested braces in the body', () => {
        const source = [
            "Then('{string} shows {int}', async ({ page }, name: string, count: number) => {",
            '    for (const row of await page.locator(name).all()) { if (count > 0) { await row.click(); } }',
            '});',
        ].join('\n');
        expect(findStepProblems(source)).toEqual([]);
    });
});

describe('missingTags', () => {
    test('lists the required tags no built scenario has', () => {
        const source = [
            'Feature: Cart',
            '  @cart @touch',
            '  Scenario: On a phone',
            '  @cart @keyboard @wip',
            '  # Not built yet, so it does not count',
            '  Scenario: By keyboard',
        ].join('\n');
        expect(missingTags(source)).toEqual(['error', 'keyboard']);
    });

    test('counts the feature\'s tags, a rule\'s and an outline\'s examples for every scenario under them', () => {
        const source = [
            '@touch',
            'Feature: Map',
            '  @error',
            '  Rule: Outages',
            '    Scenario Outline: <view>',
            '      @keyboard',
            '      Examples:',
            '        | view |',
        ].join('\n');
        expect(missingTags(source)).toEqual([]);
    });

    test('a feature tag @no-… lets the file off that tag', () => {
        const source = [
            '# @no-touch: nothing to press, it runs when the page loads',
            '@no-touch @no-keyboard',
            'Feature: Storage',
            '  Scenario: Old keys go',
        ].join('\n');
        expect(missingTags(source)).toEqual(['error']);
    });
});

describe('unexplainedExemptions', () => {
    test('asks a reason for every @no-… of the feature, and knows only the required tags', () => {
        const source = [
            '# @no-touch: nothing to press',
            '# @no-keyboard:',
            '@no-touch @no-keyboard @no-error @no-mouse',
            'Feature: Storage',
            '  # @no-error: too late, under the Feature line',
        ].join('\n');
        expect(unexplainedExemptions(source)).toEqual(['no-keyboard', 'no-error', 'no-mouse']);
    });
});

describe('compareTags', () => {
    test('fails on a new gap and on a baseline entry a scenario now covers', () => {
        const found = { 'a.feature': ['touch'], 'b.feature': ['error'] } as const;
        const baseline = { 'a.feature': ['touch', 'keyboard'] } as const;
        expect(compareTags(found, baseline)).toEqual({ missing: ['b.feature: @error'], stale: ['a.feature: @keyboard'] });
    });
});

describe('shrinkTags', () => {
    test('drops what no longer lacks and never adds', () => {
        const found = { 'a.feature': ['touch'], 'c.feature': ['error'] } as const;
        const baseline = { 'b.feature': ['touch'], 'a.feature': ['touch', 'keyboard'] } as const;
        expect(shrinkTags(found, baseline)).toEqual({ 'a.feature': ['touch'] });
    });
});

describe('parseUnusedSteps', () => {
    test('reads the rows of bddgen\'s table', () => {
        const output = [
            'Unused steps (1):',
            '┌──────┬──────┐',
            '│ Pattern / Text │ Location │',
            '├──────┼──────┤',
            String.raw`│ When I close the map dialog │ features\steps\views.steps.ts:159 │`,
            '└──────┴──────┘',
        ].join('\n');
        expect(parseUnusedSteps(output)).toEqual([String.raw`When I close the map dialog  features\steps\views.steps.ts:159`]);
        expect(parseUnusedSteps('Unused steps (0):\n')).toEqual([]);
        expect(parseUnusedSteps('Error: no config')).toBeUndefined();
    });
});
