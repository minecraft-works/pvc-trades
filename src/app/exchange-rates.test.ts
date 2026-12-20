import { beforeEach, describe, expect, it, vi } from 'vitest';

import type { App } from './app.js';
import { createExchangeRates } from './exchange-rates.js';

const chunk = vi.hoisted(() => ({ fails: true, openExchangeDialog: vi.fn() }));
const toast = vi.hoisted(() => ({ told: [] as string[] }));

vi.mock('./exchange-rates-dialog.js', () => {
    if (chunk.fails) { throw new Error('Failed to fetch dynamically imported module'); }
    return { openExchangeDialog: chunk.openExchangeDialog };
});

vi.mock('../rendering/toast.js', () => ({
    toastLoadFailure: (feature: string) => () => { toast.told.push(feature); },
}));

const app = {} as App;

describe('createExchangeRates', () => {
    beforeEach(() => {
        chunk.fails = true;
        toast.told.length = 0;
    });

    it('tells the player when the dialogs\' code fails to load, and opens them on the next try', async () => {
        const exchangeRates = createExchangeRates(app);

        await expect(exchangeRates.open('flips')).resolves.toBeUndefined();
        expect(toast.told).toEqual(['the opportunities']);
        expect(chunk.openExchangeDialog).not.toHaveBeenCalled();

        chunk.fails = false;
        await exchangeRates.open('rates');
        expect(chunk.openExchangeDialog).toHaveBeenCalledWith(app, 'rates', undefined);
        expect(toast.told).toEqual(['the opportunities']);
    });
});
