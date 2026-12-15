import { describe, expect, test } from 'vitest';

import { createTrade } from '../test-fixtures.js';
import type { Chain, ChainLeg } from './chain-model.js';
import { rankChains, toChainCandidate } from './chain-ranking.js';

function makeLeg(owner: string, paid: string, got: string): ChainLeg {
    const trade = { ...createTrade(1, 1, got, 5), shopOwner: owner };
    return { trade, uses: 1, paid: { name: paid, amount: 1 }, got: { name: got, amount: 1 }, gain: undefined };
}

function makeChain(profit: number, legs: readonly ChainLeg[]): Chain {
    const end = legs.at(-1)?.got ?? { name: 'Emerald', amount: 0 };
    return { profit, legs, end, start: { name: 'Emerald', amount: 10 }, startValue: 10, leftovers: [], distance: 0 };
}

const SCORING = { startValue: 10, tradeCost: 0.05 };

/**
 * Rank chains as the search does
 * @param chains - Chains found
 * @param max - Most kept
 * @returns The profits of the chains kept, in order
 */
function rank(chains: readonly Chain[], max = 30): readonly number[] {
    return rankChains(chains.map(chain => toChainCandidate(chain, SCORING)), max).map(candidate => candidate.chain.profit);
}

describe('toChainCandidate', () => {
    test('discounts the end value by the trade cost for every trade', () => {
        const chain = makeChain(11, [makeLeg('Ann', 'Emerald', 'Iron'), makeLeg('Ben', 'Iron', 'Emerald')]);
        expect(toChainCandidate(chain, SCORING).score).toBeCloseTo(21 / 1.05 ** 2);
        expect(toChainCandidate(chain, { ...SCORING, tradeCost: 0 }).score).toBe(21);
    });
});

describe('rankChains', () => {
    const ann = makeLeg('Ann', 'Emerald', 'Iron');
    const ben = makeLeg('Ben', 'Iron', 'Diamond');
    const cy = makeLeg('Cy', 'Diamond', 'Emerald');
    const dan = makeLeg('Dan', 'Emerald', 'Gold');
    const eve = makeLeg('Eve', 'Gold', 'Emerald');
    test('ranks by score, and fewer trades first on a tie', () => {
        const short = makeChain(5, [dan, eve]);
        const long = makeChain(40, [ann, ben, cy]);
        expect(rank([short, long])).toEqual([40, 5]);
        const tie = makeChain(10 * 1.05 - 10, [makeLeg('Fay', 'Emerald', 'Emerald')]);
        const sameScore = makeChain(10 * 1.05 ** 2 - 10, [makeLeg('Gus', 'Emerald', 'Sand'), makeLeg('Hal', 'Sand', 'Emerald')]);
        expect(rankChains([sameScore, tie].map(chain => toChainCandidate(chain, SCORING)), 30).map(candidate => candidate.chain.legs.length)).toEqual([1, 2]);
    });

    test('leaves out a chain that starts with all the legs of a better one, or shares half of its legs', () => {
        const best = makeChain(50, [ann, ben, cy]);
        const prefix = makeChain(30, [ann, ben]);
        const sharesHalf = makeChain(20, [dan, ben]);
        const own = makeChain(10, [dan, eve]);
        expect(rank([prefix, best, sharesHalf, own])).toEqual([50, 10]);
    });

    test('treats an owner\'s twin shops as one', () => {
        const twin = { ...ann, trade: { ...ann.trade, x: 50 } };
        expect(rank([makeChain(50, [ann, ben, cy]), makeChain(49, [twin, ben, cy])])).toEqual([50]);
    });

    test('keeps at most the number asked for', () => {
        expect(rank([makeChain(50, [ann, ben, cy]), makeChain(10, [dan, eve])], 1)).toEqual([50]);
    });
});
