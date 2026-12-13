/**
 * Collects uncaught errors in memory until the reporter (a lazy chunk) takes
 * them. Everything in this file is in the initial bundle, so it stays tiny:
 * the text is scrubbed only when it is sent (batch.ts).
 *
 * @module telemetry/error-buffer
 */

import { RUM_BUFFER } from '../constants/thresholds.js';

/** An uncaught error as the browser reported it, not yet scrubbed */
export interface RawError {
    readonly k: 'error' | 'rejection';
    /** The message */
    readonly m: string;
    /** `file:line:col` of an `error` event, the stack of a rejection; may be empty */
    readonly src: string;
}

/** The errors of this page view */
export interface ErrorBuffer {
    /** Distinct errors so far, at most `RUM_BUFFER.MAX_ERRORS` */
    readonly errors: RawError[];
    /** Called after an error was added */
    onError: (() => void) | undefined;
}

function text(value: unknown): string {
    return typeof value === 'string' ? value.slice(0, RUM_BUFFER.MAX_RAW_CHARS) : '';
}

/**
 * Start recording `error` and `unhandledrejection` events.
 * @param target - Where the events are dispatched (the window)
 * @returns The buffer
 */
export function installErrorBuffer(target: Pick<Window, 'addEventListener'> = globalThis): ErrorBuffer {
    const errors: RawError[] = [];
    const buffer: ErrorBuffer = { errors, onError: undefined };
    const add = (k: RawError['k'], message: unknown, source: unknown): void => {
        const error = { k, m: text(message), src: text(source) };
        if (errors.length < RUM_BUFFER.MAX_ERRORS && !errors.some(({ m, src }) => m === error.m && src === error.src)) {
            errors.push(error);
            buffer.onError?.();
        }
    };
    target.addEventListener('error', ({ message, filename, lineno, colno }) => {
        add('error', message, filename && `${filename}:${String(lineno)}:${String(colno)}`);
    });
    target.addEventListener('unhandledrejection', (event) => {
        const reason: unknown = event.reason;
        const isError = reason instanceof Error;
        add('rejection', isError ? reason.message : `non-Error rejection (${typeof reason})`, isError && reason.stack);
    });
    return buffer;
}
