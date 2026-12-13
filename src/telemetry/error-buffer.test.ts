import { describe, expect, test, vi } from 'vitest';

import { RUM_BUFFER } from '../constants/thresholds.js';
import { installErrorBuffer } from './error-buffer.js';

function dispatchError(target: EventTarget, fields: { message: string; filename: string; lineno: number; colno: number }): void {
    target.dispatchEvent(Object.assign(new Event('error'), fields));
}

function dispatchRejection(target: EventTarget, reason: unknown): void {
    target.dispatchEvent(Object.assign(new Event('unhandledrejection'), { reason }));
}

describe('installErrorBuffer', () => {
    test('records error events and rejections', () => {
        const target = new EventTarget();
        const buffer = installErrorBuffer(target);
        const boom = new Error('boom');

        dispatchError(target, { message: 'Uncaught TypeError: x', filename: 'https://a.test/index.js', lineno: 3, colno: 4 });
        dispatchRejection(target, boom);
        dispatchRejection(target, 'plain string');
        dispatchRejection(target, { not: 'an error' });

        expect(buffer.errors).toEqual([
            { k: 'error', m: 'Uncaught TypeError: x', src: 'https://a.test/index.js:3:4' },
            { k: 'rejection', m: 'boom', src: boom.stack?.slice(0, RUM_BUFFER.MAX_RAW_CHARS) },
            { k: 'rejection', m: 'non-Error rejection (string)', src: '' },
            { k: 'rejection', m: 'non-Error rejection (object)', src: '' },
        ]);
    });

    test('never stores the value of a rejection that is not an Error', () => {
        const target = new EventTarget();
        const buffer = installErrorBuffer(target);

        dispatchRejection(target, 'Notch sold Elytra');
        dispatchRejection(target, { owner: 'Notch' });

        expect(JSON.stringify(buffer.errors)).not.toMatch(/Notch|Elytra/);
    });

    test('has no source for an error event without a file (cross-origin scripts)', () => {
        const target = new EventTarget();
        const buffer = installErrorBuffer(target);

        dispatchError(target, { message: 'Script error.', filename: '', lineno: 0, colno: 0 });

        expect(buffer.errors).toEqual([{ k: 'error', m: 'Script error.', src: '' }]);
    });

    test('keeps each distinct error once, up to MAX_ERRORS', () => {
        const target = new EventTarget();
        const buffer = installErrorBuffer(target);

        for (let index = 0; index < RUM_BUFFER.MAX_ERRORS + 5; index++) {
            dispatchRejection(target, new Error(`error ${String(index)}`));
            dispatchRejection(target, new Error('error 0'));
        }

        expect(buffer.errors).toHaveLength(RUM_BUFFER.MAX_ERRORS);
    });

    test('cuts long texts', () => {
        const target = new EventTarget();
        const buffer = installErrorBuffer(target);

        dispatchRejection(target, new Error('x'.repeat(5000)));

        expect(buffer.errors[0]?.m).toHaveLength(RUM_BUFFER.MAX_RAW_CHARS);
        expect(buffer.errors[0]?.src.length).toBeLessThanOrEqual(RUM_BUFFER.MAX_RAW_CHARS);
    });

    test('calls onError for a new error only', () => {
        const target = new EventTarget();
        const buffer = installErrorBuffer(target);
        const onError = vi.fn();
        buffer.onError = onError;

        const same = new Error('same');
        dispatchRejection(target, same);
        dispatchRejection(target, same);

        expect(onError).toHaveBeenCalledTimes(1);
    });
});
