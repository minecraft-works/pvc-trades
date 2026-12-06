import { describe, expect, test, vi } from 'vitest';

import { fetchBoundedText } from './bounded-fetch.js';

function stream(chunks: readonly Uint8Array[]): ReadableStream<Uint8Array> {
    return new ReadableStream({
        start(controller) {
            for (const chunk of chunks) { controller.enqueue(chunk); }
            controller.close();
        },
    });
}

describe('fetchBoundedText', () => {
    test('returns the body, decoding characters split across chunks', async () => {
        const bytes = new TextEncoder().encode('naïve ✓');
        const send = vi.fn<typeof fetch>(() => Promise.resolve(new Response(stream([bytes.slice(0, 3), bytes.slice(3)]))));

        await expect(fetchBoundedText('https://feed.test/data.json', { fetch: send })).resolves.toBe('naïve ✓');
        expect(send.mock.calls[0]?.[1]?.signal).toBeInstanceOf(AbortSignal);
    });

    test('rejects a non-OK status', async () => {
        const send = vi.fn<typeof fetch>(() => Promise.resolve(new Response('nope', { status: 503 })));

        await expect(fetchBoundedText('https://feed.test/data.json', { fetch: send })).rejects.toThrow('https://feed.test/data.json returned 503');
    });

    test('rejects a declared size over the limit without reading the body', async () => {
        const body = stream([new Uint8Array(10)]);
        const send = vi.fn<typeof fetch>(() => Promise.resolve(new Response(body, { headers: { 'Content-Length': '1000' } })));

        await expect(fetchBoundedText('https://feed.test/data.json', { fetch: send, maxBytes: 100 })).rejects.toThrow('larger than 100 bytes');
        expect(body.locked).toBe(false);
    });

    test('stops streaming a body over the limit that declared nothing', async () => {
        const send = vi.fn<typeof fetch>(() => Promise.resolve(new Response(stream([new Uint8Array(60), new Uint8Array(60), new Uint8Array(60)]))));

        await expect(fetchBoundedText('https://feed.test/data.json', { fetch: send, maxBytes: 100 })).rejects.toThrow('larger than 100 bytes');
    });

    test('accepts a body of exactly the limit', async () => {
        const send = vi.fn<typeof fetch>(() => Promise.resolve(new Response('x'.repeat(100))));

        await expect(fetchBoundedText('https://feed.test/data.json', { fetch: send, maxBytes: 100 })).resolves.toHaveLength(100);
    });

    test('fails when the download outlasts the time limit', async () => {
        // A fetch that honours its signal, as the real one does, and never answers
        const send = vi.fn<typeof fetch>((_url, init) => new Promise((_resolve, reject) => {
            init?.signal?.addEventListener('abort', () => { reject(init.signal?.reason as Error); });
        }));

        await expect(fetchBoundedText('https://feed.test/data.json', { fetch: send, timeoutMs: 20 })).rejects.toThrow();
    });
});
