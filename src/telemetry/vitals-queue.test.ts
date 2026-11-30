import { describe, expect, test } from 'vitest';

import type { VitalEvent } from './batch.js';
import { createVitalsQueue } from './vitals-queue.js';

const CLS: VitalEvent = { n: 'CLS', v: 0.05, r: 'g' };
const INP: VitalEvent = { n: 'INP', v: 180, r: 'ni' };

describe('createVitalsQueue', () => {
    test('hands out each recorded vital once, the latest value of a name', () => {
        const queue = createVitalsQueue();

        queue.record(INP, 'navigate');
        queue.record({ ...INP, v: 200 }, 'navigate');

        expect(queue.take()).toEqual([{ ...INP, v: 200 }]);
        expect(queue.take()).toEqual([]);
    });

    test('ignores a vital that web-vitals reports again when the page is hidden again', () => {
        const queue = createVitalsQueue();
        queue.record(CLS, 'navigate');
        queue.take();

        queue.record({ ...CLS, v: 0.2 }, 'navigate');

        expect(queue.take()).toEqual([]);
    });

    test('hands out the vitals that were not sent yet', () => {
        const queue = createVitalsQueue();
        queue.record(CLS, 'navigate');
        queue.take();

        queue.record(INP, 'navigate');

        expect(queue.take()).toEqual([INP]);
    });

    test('a restore from the back/forward cache is a new page view and reports again', () => {
        const queue = createVitalsQueue();
        queue.record(CLS, 'navigate');
        queue.record(INP, 'navigate');
        queue.take();

        queue.record({ ...CLS, v: 0.01 }, 'back-forward-cache');
        queue.record({ ...CLS, v: 0.02 }, 'navigate');

        expect(queue.take()).toEqual([{ ...CLS, v: 0.02 }]);
        queue.record(INP, 'navigate');
        expect(queue.take()).toEqual([]);
    });
});
