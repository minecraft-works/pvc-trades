/**
 * Unit tests for src/search/deviation.ts
 */
import { describe, expect, test } from 'vitest';

import { createTrade } from '../test-fixtures.js';
import type { DeviationResult } from '../types.js';
import { confidentOnly, createDeviationLookup, isEstimate } from './deviation.js';

const confident: DeviationResult = { ratio: 0.9, percent: -10, text: '−10%', isGood: true, basis: 'market' };
const estimate: DeviationResult = { ratio: 0.5, percent: -50, text: '≈−50%', isGood: true, basis: 'estimate' };

describe('deviation lookup', () => {
    test('returns the deviation the pipeline calculated for each trade', () => {
        const first = createTrade(1, 1, 'Sand', 1);
        const second = createTrade(1, 2, 'Sand', 1);
        const getDeviation = createDeviationLookup({ trades: [first, second], deviations: [confident, undefined] });
        expect(getDeviation(first)).toBe(confident);
        expect(getDeviation(second)).toBeUndefined();
        expect(getDeviation(createTrade(1, 3, 'Sand', 1))).toBeUndefined();
    });

    test('gives no deviation before data is loaded', () => {
        expect(createDeviationLookup(undefined)(createTrade(1, 1, 'Sand', 1))).toBeUndefined();
    });
});

describe('estimates', () => {
    test('are recognised and dropped where only confident judgements count', () => {
        const sure = createTrade(1, 1, 'Sand', 1);
        const guess = createTrade(1, 2, 'Sand', 1);
        const getDeviation = createDeviationLookup({ trades: [sure, guess], deviations: [confident, estimate] });
        expect(isEstimate(estimate)).toBe(true);
        expect(isEstimate(confident)).toBe(false);
        expect(confidentOnly(getDeviation)(sure)).toBe(confident);
        expect(confidentOnly(getDeviation)(guess)).toBeUndefined();
    });
});
