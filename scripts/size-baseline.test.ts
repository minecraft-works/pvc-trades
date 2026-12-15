import { describe, expect, test } from 'vitest';

import {
    compareWithBaseline,
    findOffenders,
    formatProblem,
    shrinkBaseline,
    type SizeBaseline,
    sizeLimitsFor,
    type SizeOffender} from './size-baseline.js';

const offender = (path: string, lines: number, name?: string): SizeOffender =>
    ({ path, ...(name !== undefined && { name }), line: 1, lines, limit: name === undefined ? 400 : 75 });

const baseline: SizeBaseline = {
    files: { 'src/big.ts': 450 },
    functions: { 'src/app/setup.ts': { createSetup: 120 } }
};

describe('sizeLimitsFor', () => {
    test.each([
        ['src/app/app.ts', { file: 400, function: 75 }],
        ['workers/sync/index.ts', { file: 400, function: 75 }],
        ['scripts/run-knip.ts', { file: 400, function: 75 }],
        ['tests/cart.spec.ts', { function: 200 }],
        ['src/library.test.ts', {}],
        ['features/steps/cart.steps.ts', {}],
        ['tests/helpers/app.ts', {}]
    ])('%s', (path, limits) => {
        expect(sizeLimitsFor(path)).toEqual(limits);
    });
});

describe('findOffenders', () => {
    test('lists the file and the functions over their limits', () => {
        const size = {
            lines: 401,
            functions: [{ name: 'long', line: 3, lines: 76 }, { name: 'short', line: 90, lines: 75 }]
        };
        expect(findOffenders('src/a.ts', size)).toEqual([
            { path: 'src/a.ts', line: 1, lines: 401, limit: 400 },
            { path: 'src/a.ts', name: 'long', line: 3, lines: 76, limit: 75 }
        ]);
    });

    test('has no limits for unit tests', () => {
        expect(findOffenders('src/a.test.ts', { lines: 900, functions: [{ name: 'x', line: 1, lines: 500 }] })).toEqual([]);
    });
});

describe('compareWithBaseline', () => {
    test('accepts offenders at their baseline size', () => {
        expect(compareWithBaseline([offender('src/big.ts', 450), offender('src/app/setup.ts', 120, 'createSetup')], baseline))
            .toEqual([]);
    });

    test('reports new, grown, shrunk and fixed entries', () => {
        const problems = compareWithBaseline([
            offender('src/big.ts', 451),
            offender('src/app/setup.ts', 100, 'createSetup'),
            offender('src/app/other.ts', 80, 'createOther')
        ], { ...baseline, files: { ...baseline.files, 'src/gone.ts': 500 } });
        expect(problems.map((problem) => [problem.kind, problem.path, problem.name])).toEqual([
            ['grown', 'src/big.ts', undefined],
            ['shrunk', 'src/app/setup.ts', 'createSetup'],
            ['new', 'src/app/other.ts', 'createOther'],
            ['fixed', 'src/gone.ts', undefined]
        ]);
    });

    test('treats a renamed function as fixed plus new', () => {
        const problems = compareWithBaseline([offender('src/big.ts', 450), offender('src/app/setup.ts', 120, 'renamed')], baseline);
        expect(problems.map((problem) => [problem.kind, problem.name])).toEqual([['new', 'renamed'], ['fixed', 'createSetup']]);
    });
});

describe('shrinkBaseline', () => {
    test('lowers shrunk entries and drops fixed ones', () => {
        expect(shrinkBaseline([offender('src/app/setup.ts', 90, 'createSetup')], baseline))
            .toEqual({ files: {}, functions: { 'src/app/setup.ts': { createSetup: 90 } } });
    });

    test('never adds or raises an entry', () => {
        expect(shrinkBaseline([offender('src/big.ts', 460), offender('src/new.ts', 500)], baseline))
            .toEqual({ files: { 'src/big.ts': 450 }, functions: {} });
    });
});

describe('formatProblem', () => {
    test('says where, what and what to do', () => {
        expect(formatProblem({ kind: 'grown', path: 'src/a.ts', name: 'run', line: 7, lines: 80, baseline: 78 }))
            .toBe('src/a.ts:7 function run: 80 lines, grown from 78 in the size baseline: split it');
        expect(formatProblem({ kind: 'new', path: 'src/a.ts', line: 1, lines: 401, limit: 400 }))
            .toBe('src/a.ts:1 file: 401 lines, over the limit of 400: split it');
    });
});
