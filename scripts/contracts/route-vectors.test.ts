import { readFileSync } from 'node:fs';
import path from 'node:path';

import { describe, expect, test } from 'vitest';

import { routeVectorFiles } from './route-vectors.js';

const ROOT = path.resolve(import.meta.dirname, '../..');

const read = (file: string): string => readFileSync(path.resolve(ROOT, file), 'utf8');

describe('route vectors', () => {
    test.each([...routeVectorFiles(read)])('%s: the website computes every order it holds', (file, recomputed) => {
        const committed = JSON.parse(read(file)) as readonly { readonly order: readonly number[] }[];
        const orders = (JSON.parse(recomputed) as typeof committed).map(vector => vector.order);
        const differences = committed.flatMap((vector, index) => (JSON.stringify(vector.order) === JSON.stringify(orders[index])
            ? []
            : [`${String(index)}: ${JSON.stringify(vector.order)} ≠ ${JSON.stringify(orders[index])}`]));

        expect(differences).toEqual([]);
        expect(committed.length).toBeGreaterThan(0);
    });

    test('reads only valid vectors', () => {
        expect(() => routeVectorFiles(() => '[{"points":[[0,0,"overworld"]],"order":[0]}]')).toThrow(/vector 0/u);
        expect(() => routeVectorFiles(() => '{}')).toThrow(/not an array/u);
    });
});
