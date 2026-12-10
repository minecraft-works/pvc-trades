/**
 * Vite plugin for `npm run dev:sync`: device sync without deploying (ADR-045).
 * The dev server runs the real sync Worker and Durable Object code on the
 * in-memory runtime the tests use (Node's SQLite, tests/helpers/sync-worker-stub.ts):
 * HTTP at `/pvc-trades/api/sync/…`, the WebSocket at `/pvc-trades/api/sync/ws`
 * (a minimal server for text frames), and `config.json` with that `syncUrl`.
 * Same origin as the page, so the CSP allows it as 'self'. The data lasts until
 * the dev server stops. `wrangler dev` runs the Worker in workerd instead.
 *
 * @module scripts/vite-plugin-sync
 */

import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import type { IncomingMessage } from 'node:http';
import type { Duplex } from 'node:stream';

import type { Plugin } from 'vite';

import { createSyncWorkerStub, type FakeSocket, type SyncWorkerStub } from '../tests/helpers/sync-worker-stub.js';

const WEBSOCKET_GUID = '258EAFA5-E914-47DA-95CA-C5AB0DC85B11';
const OPCODE = { TEXT: 0x1, CLOSE: 0x8, PING: 0x9, PONG: 0xA } as const;

/**
 * A WebSocket frame from the server (unmasked)
 * @param opcode - Frame type
 * @param payload - Payload
 * @returns The frame
 */
function frame(opcode: number, payload: Buffer): Buffer {
    const length = payload.length;
    let header: Buffer;
    if (length < 126) {
        header = Buffer.from([0x80 | opcode, length]);
    } else if (length < 65_536) {
        header = Buffer.alloc(4);
        header.writeUInt8(0x80 | opcode, 0);
        header.writeUInt8(126, 1);
        header.writeUInt16BE(length, 2);
    } else {
        header = Buffer.alloc(10);
        header.writeUInt8(0x80 | opcode, 0);
        header.writeUInt8(127, 1);
        header.writeBigUInt64BE(BigInt(length), 2);
    }
    return Buffer.concat([header, payload]);
}

/**
 * Read one frame (from the browser: masked)
 * @param buffer - Bytes received so far
 * @param offset - Where the frame starts
 * @returns The frame and where the next one starts, or undefined while it is incomplete
 */
function readFrame(buffer: Buffer, offset: number): { opcode: number; payload: Buffer; end: number } | undefined {
    if (buffer.length - offset < 2) { return undefined; }
    const opcode = (buffer[offset] ?? 0) & 0x0F;
    const second = buffer[offset + 1] ?? 0;
    const lengthBytes = { 126: 2, 127: 8 }[second & 0x7F] ?? 0;
    const maskStart = offset + 2 + lengthBytes;
    if (buffer.length < maskStart) { return undefined; }
    let length = second & 0x7F;
    if (lengthBytes === 2) {
        length = buffer.readUInt16BE(offset + 2);
    } else if (lengthBytes === 8) {
        length = Number(buffer.readBigUInt64BE(offset + 2));
    }
    const masked = (second & 0x80) !== 0;
    const start = maskStart + (masked ? 4 : 0);
    if (buffer.length < start + length) { return undefined; }
    const payload = Buffer.from(buffer.subarray(start, start + length));
    if (masked) {
        for (let index = 0; index < payload.length; index++) { payload[index] = (payload[index] ?? 0) ^ (buffer[maskStart + (index % 4)] ?? 0); }
    }
    return { opcode, payload, end: start + length };
}

/**
 * Read the complete frames at the start of a buffer
 * @param buffer - Bytes received so far
 * @returns The frames, and the bytes of an incomplete one
 */
function readFrames(buffer: Buffer): { frames: { opcode: number; payload: Buffer }[]; rest: Buffer } {
    const frames: { opcode: number; payload: Buffer }[] = [];
    let offset = 0;
    for (let next = readFrame(buffer, offset); next; next = readFrame(buffer, offset)) {
        frames.push({ opcode: next.opcode, payload: next.payload });
        offset = next.end;
    }
    return { frames, rest: buffer.subarray(offset) };
}

/**
 * Accept a WebSocket and bridge it to an account's Durable Object
 * @param stub - The in-memory Worker
 * @param request - The upgrade request
 * @param socket - Its socket
 */
function bridgeSocket(stub: SyncWorkerStub, request: IncomingMessage, socket: Duplex): void {
    const key = request.headers['sec-websocket-key'];
    if (typeof key !== 'string') {
        socket.destroy();
        return;
    }
    // eslint-disable-next-line sonarjs/hashing -- RFC 6455: the handshake's accept value is a SHA-1, not a secret
    const accept = createHash('sha1').update(key + WEBSOCKET_GUID).digest('base64');
    socket.write(`HTTP/1.1 101 Switching Protocols\r\nUpgrade: websocket\r\nConnection: Upgrade\r\nSec-WebSocket-Accept: ${accept}\r\n\r\n`);

    const accountId = new URL(request.url ?? '/', 'http://localhost').searchParams.get('a') ?? '';
    const fake: FakeSocket = stub.connect(accountId);
    const closeCode = Buffer.alloc(2);
    fake.onSend = (message) => { socket.write(frame(OPCODE.TEXT, Buffer.from(message))); };
    fake.onClose = (code) => {
        closeCode.writeUInt16BE(code);
        socket.end(frame(OPCODE.CLOSE, closeCode));
    };
    const dropped = (): void => {
        if (fake.closeCode !== undefined) { return; }
        fake.closeCode = 1000;
        stub.account(accountId).object.webSocketClose(fake, 1000);
    };

    let pending: Buffer = Buffer.alloc(0);
    socket.on('data', (chunk: Buffer) => {
        const { frames, rest } = readFrames(Buffer.concat([pending, chunk]));
        pending = rest;
        for (const { opcode, payload } of frames) {
            if (opcode === OPCODE.TEXT) { void stub.message(accountId, fake, payload.toString('utf8')); }
            if (opcode === OPCODE.PING) { socket.write(frame(OPCODE.PONG, payload)); }
            if (opcode === OPCODE.CLOSE) {
                dropped();
                socket.end(frame(OPCODE.CLOSE, payload.subarray(0, 2)));
            }
        }
    });
    socket.on('close', dropped);
    socket.on('error', dropped);
}

/**
 * Read a request body
 * @param request - Request
 * @returns The body text, or undefined without one
 */
async function readBody(request: IncomingMessage): Promise<string | undefined> {
    const chunks: Buffer[] = [];
    for await (const chunk of request) {
        if (chunk instanceof Uint8Array) { chunks.push(Buffer.from(chunk)); }
    }
    return chunks.length > 0 ? Buffer.concat(chunks).toString('utf8') : undefined;
}

/**
 * Device sync on the dev server, in `--mode sync`
 * @param base - The app's base path, e.g. `/pvc-trades/`
 * @returns Plugin
 */
export function localSyncWorker(base: string): Plugin {
    const prefix = `${base}api/sync`;
    return {
        name: 'local-sync-worker',
        apply: (_config, environment) => environment.command === 'serve' && environment.mode === 'sync',
        configureServer(server) {
            const stub = createSyncWorkerStub();
            server.middlewares.use(`${base}config.json`, (request, response) => {
                const config: unknown = JSON.parse(readFileSync('public/config.json', 'utf8'));
                response.setHeader('Content-Type', 'application/json');
                response.end(JSON.stringify({ ...(typeof config === 'object' && config), syncUrl: `http://${request.headers.host ?? 'localhost:5173'}${prefix}/` }));
            });
            server.middlewares.use(prefix, (request, response) => {
                void (async () => {
                    const headers: Record<string, string> = {};
                    const { authorization } = request.headers;
                    if (authorization !== undefined) { headers['Authorization'] = authorization; }
                    const body = await readBody(request);
                    // Without an Origin, as the game mod: same origin anyway, and any dev port works
                    const answer = await stub.fetch(request.url ?? '/', { headers, method: request.method ?? 'GET', ...(body !== undefined && { body }) });
                    response.statusCode = answer.status;
                    answer.headers.forEach((value, name) => { response.setHeader(name, value); });
                    response.end(answer.status === 204 ? undefined : await answer.text());
                })();
            });
            server.httpServer?.on('upgrade', (request: IncomingMessage, socket: Duplex) => {
                if (request.url?.startsWith(`${prefix}/ws`)) { bridgeSocket(stub, request, socket); }
            });
        },
    };
}
