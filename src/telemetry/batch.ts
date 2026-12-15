/**
 * Builds the anonymous report that is sent to the telemetry Worker (ADR-028).
 * Everything that reaches the report is either a number, a value from a short
 * list, or text that went through {@link scrubMessage} / {@link scrubSource}.
 *
 * @module telemetry/batch
 */

import { RUM_BUFFER } from '../constants/thresholds.js';
import { isAbsoluteUrl } from '../guards.js';
import type { RawError } from './error-buffer.js';

/** Size limits of the anonymous performance and error reports (ADR-028); lazy code only, so not in src/constants/ */
export const RUM = {
    /** Events in one report; the Worker enforces the same limit (workers/telemetry/index.ts) */
    MAX_EVENTS: 20,
    /** Longest error message sent; the Worker enforces the same limit */
    MAX_MESSAGE_CHARS: 160,
} as const;

/** Version of the report format; the Worker rejects other versions */
const FORMAT_VERSION = 1;

/** The Core Web Vitals that are reported */
export type VitalName = 'LCP' | 'INP' | 'CLS' | 'FCP' | 'TTFB';

/** Rating of a vital: good, needs improvement, poor */
export type VitalRating = 'g' | 'ni' | 'p';

/** One measured vital */
export interface VitalEvent {
    readonly n: VitalName;
    readonly v: number;
    readonly r: VitalRating;
}

/** What is the same for every event of a page view */
export interface BatchContext {
    /** Build id of the app (`buildIdFromUrl()`) */
    readonly build: string;
    /** `m` = touch device, `d` = other */
    readonly device: 'm' | 'd';
    /** `navigator.connection.effectiveType`, if the browser has it */
    readonly connection: string | undefined;
    /** Navigation type of the page view (`navigate`, `reload`, ...) */
    readonly navigation: string | undefined;
    /** Origin of the page, to tell the app's own stack frames from others */
    readonly origin: string;
}

/** What a page view has to report */
export interface BatchEvents {
    /** Measured vitals */
    readonly vitals: readonly VitalEvent[];
    /** Uncaught errors, not yet scrubbed */
    readonly errors: readonly RawError[];
}

const CONNECTIONS: ReadonlySet<string> = new Set(['slow-2g', '2g', '3g', '4g']);
const NAVIGATIONS: ReadonlySet<string> = new Set(['navigate', 'reload', 'back-forward', 'back-forward-cache', 'prerender', 'restore']);
const BUILD_ID: Readonly<RegExp> = /^[\w.-]{1,32}$/;
const DIGITS: Readonly<RegExp> = /^\d+$/;

const LETTER: Readonly<RegExp> = /^\p{L}$/u;

// An apostrophe between two letters (can't, Steve's) is part of a word, not a quote
function isQuote(text: string, index: number): boolean {
    const char = text.charAt(index);
    if (char === "'") {
        return !(LETTER.test(text.charAt(index - 1)) && LETTER.test(text.charAt(index + 1)));
    }
    return char === '"' || char === '`';
}

// Replace everything from the first quote to the last one by an ellipsis, as one span: quotes
// inside quoted text (JSON in a message) must not end it early. A single quote is never closed,
// so it removes all after it.
function stripQuoted(text: string): string {
    const quotes = Array.from({ length: text.length }, (_char, index) => index).filter(index => isQuote(text, index));
    const first = quotes.at(0);
    const last = quotes.at(-1);
    if (first === undefined || last === undefined) { return text; }
    return `${text.slice(0, first)}…${first === last ? '' : text.slice(last + 1)}`;
}

// A word that holds a URL becomes its file name, with an ellipsis if the URL had a query or hash
function urlToFileName(word: string): string {
    const [address = ''] = word.split(/[?#]/, 1);
    return `${address.split('/').pop() ?? ''}${address === word ? '' : '…'}`;
}

/**
 * Remove what could identify someone or something from an error message:
 * quoted text (where names and values end up), URLs (except their file name),
 * and everything after a quote that is never closed. Keeps at most
 * `RUM.MAX_MESSAGE_CHARS` characters.
 * @param message - The raw error message
 * @returns The message with the removed parts replaced by an ellipsis
 *
 * @example
 * scrubMessage("Cannot read properties of undefined (reading 'Diamond Sword')")
 * // 'Cannot read properties of undefined (reading …)'
 */
export function scrubMessage(message: string): string {
    return stripQuoted(message.slice(0, RUM_BUFFER.MAX_RAW_CHARS))
        .split(/\s+/)
        .filter(word => word !== '')
        .map(word => (word.includes('://') ? urlToFileName(word) : word))
        .join(' ')
        .slice(0, RUM.MAX_MESSAGE_CHARS);
}

// The URL, line and column of a `url:line:col` word of a stack; undefined for any other word
function parsePosition(word: string): { url: URL | undefined; line: string; column: string } | undefined {
    const parts = word.split(':');
    const column = parts.pop() ?? '';
    const line = parts.pop() ?? '';
    const address = parts.join(':');
    if (!DIGITS.test(line) || !DIGITS.test(column) || !address.includes('://')) { return undefined; }
    // Firefox writes `function@url:line:col`
    const url = address.slice(address.lastIndexOf('@', address.indexOf('://')) + 1);
    return { url: isAbsoluteUrl(url) ? new URL(url) : undefined, line, column };
}

/**
 * Reduce a stack or `file:line:col` position to the first position in the
 * app's own code: the file's name and the line and column, without the path
 * or query.
 * @param raw - A stack trace or a `file:line:col` position
 * @param origin - Origin of the app
 * @returns `file.js:line:col`; empty if `raw` has no position; `undefined` if
 * all its positions are in other people's code (browser extensions, ...)
 *
 * @example
 * scrubSource('Error\n  at f (https://a.test/x/index-1.js?t=2:3:4)', 'https://a.test') // 'index-1.js:3:4'
 */
export function scrubSource(raw: string, origin: string): string | undefined {
    const positions = raw.split(/[\s()]+/).flatMap(word => parsePosition(word) ?? []);
    const own = positions.find(({ url }) => url?.origin === origin);
    if (own?.url) {
        return `${own.url.pathname.split('/').pop() ?? ''}:${own.line}:${own.column}`;
    }
    return positions.length > 0 ? undefined : '';
}

/**
 * The address reports are sent to.
 * @param base - The `telemetryUrl` of the config, with or without a trailing slash
 * @returns The Worker's `/collect` URL
 */
export function collectUrl(base: string): string {
    const prefix = base.endsWith('/') ? base : `${base}/`;
    return `${prefix}collect`;
}

function roundVital({ n, v, r }: VitalEvent): { t: 'vital'; n: VitalName; v: number; r: VitalRating } {
    // CLS is a small fraction; the others are milliseconds
    return { t: 'vital', v: n === 'CLS' ? Math.round(v * 1000) / 1000 : Math.round(v), n, r };
}

function scrubErrors(errors: readonly RawError[], origin: string): { t: 'err'; k: RawError['k']; m: string; src: string }[] {
    return errors
        .slice(0, RUM_BUFFER.MAX_ERRORS)
        .flatMap(({ k, m, src }) => {
            const source = scrubSource(src, origin);
            // A rejection without a frame in our own code comes from elsewhere (extensions, injected scripts)
            return source === undefined || (k === 'rejection' && source === '') ? [] : [{ t: 'err' as const, m: scrubMessage(m), src: source, k }];
        })
        .filter((error, index, all) => all.findIndex(other => other.m === error.m && other.src === error.src) === index);
}

/**
 * Build the JSON of one report. Errors are scrubbed, deduplicated and capped,
 * and the whole report has at most `RUM.MAX_EVENTS` events.
 * @param context - What is the same for the page view
 * @param events - The measured vitals and the uncaught errors
 * @returns JSON text; `undefined` if there is nothing to report
 */
export function buildBatch(context: BatchContext, events: BatchEvents): string | undefined {
    const vitals = events.vitals.filter(({ v }) => Number.isFinite(v) && v >= 0).map(vital => roundVital(vital));
    const all = [...vitals, ...scrubErrors(events.errors, context.origin)].slice(0, RUM.MAX_EVENTS);
    if (all.length === 0) { return undefined; }
    const { build, connection, navigation } = context;
    return JSON.stringify({
        v: FORMAT_VERSION,
        b: BUILD_ID.test(build) ? build : 'unknown',
        d: context.device,
        ...(connection !== undefined && CONNECTIONS.has(connection) && { c: connection }),
        ...(navigation !== undefined && NAVIGATIONS.has(navigation) && { nav: navigation }),
        e: all,
    });
}
