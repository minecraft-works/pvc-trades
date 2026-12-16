import { describe, expect, test } from 'vitest';

import { findCentralDirectory, localDataStart, readCentralDirectory } from './jar-entry.js';

/** A file to put in a test zip */
interface ZipFile {
    readonly name: string;
    readonly data: Uint8Array;
    /** Bytes of extra field in its local header only */
    readonly localExtra?: number;
}

/**
 * Bytes of a fixed size, written through a DataView
 * @param size - Their size
 * @param write - Writes them
 * @returns The bytes
 */
function bytesOf(size: number, write: (view: DataView, bytes: Uint8Array) => void): Uint8Array {
    const bytes = new Uint8Array(size);
    write(new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength), bytes);
    return bytes;
}

/**
 * A zip of stored files, built by hand as a jar is laid out: local headers and data, the central directory, the end record
 * @param files - The files
 * @param comment - The zip's comment, after its end record
 * @returns The zip
 */
function buildZip(files: readonly ZipFile[], comment = ''): Uint8Array {
    const encoder = new TextEncoder();
    const parts: Uint8Array[] = [];
    const directory: Uint8Array[] = [];
    let offset = 0;
    for (const file of files) {
        const name = encoder.encode(file.name);
        const extra = file.localExtra ?? 0;
        const local = bytesOf(30 + name.length + extra, (view, bytes) => {
            view.setUint32(0, 0x04_03_4B_50, true);
            view.setUint16(26, name.length, true);
            view.setUint16(28, extra, true);
            bytes.set(name, 30);
        });
        const at = offset;
        directory.push(bytesOf(46 + name.length, (view, bytes) => {
            view.setUint32(0, 0x02_01_4B_50, true);
            view.setUint32(20, file.data.length, true);
            view.setUint16(28, name.length, true);
            view.setUint32(42, at, true);
            bytes.set(name, 46);
        }));
        parts.push(local, file.data);
        offset += local.byteLength + file.data.length;
    }
    const directorySize = directory.reduce((sum, part) => sum + part.length, 0);
    const commentBytes = encoder.encode(comment);
    const end = bytesOf(22 + commentBytes.length, (view, bytes) => {
        view.setUint32(0, 0x06_05_4B_50, true);
        view.setUint32(12, directorySize, true);
        view.setUint32(16, offset, true);
        view.setUint16(20, commentBytes.length, true);
        bytes.set(commentBytes, 22);
    });
    const all = [...parts, ...directory, end];
    const zip = new Uint8Array(all.reduce((sum, part) => sum + part.length, 0));
    let at = 0;
    for (const part of all) {
        zip.set(part, at);
        at += part.length;
    }
    return zip;
}

const dye = new Uint8Array([1, 2, 3, 4]);
const glint = new Uint8Array([9, 8, 7]);

describe('reading a file out of a jar', () => {
    const zip = buildZip([
        { name: 'assets/minecraft/textures/item/brown_dye.png', data: dye },
        { name: 'assets/minecraft/textures/misc/enchanted_glint_item.png', data: glint, localExtra: 5 },
    ], 'a comment after the end record');

    test('finds every file through the central directory, and its data behind the local header', () => {
        const place = findCentralDirectory(zip.subarray(-100));
        expect(place).toBeDefined();
        const entries = readCentralDirectory(zip.subarray(place?.offset, (place?.offset ?? 0) + (place?.size ?? 0)));
        expect(entries.map(entry => entry.name)).toEqual([
            'assets/minecraft/textures/item/brown_dye.png',
            'assets/minecraft/textures/misc/enchanted_glint_item.png',
        ]);
        for (const [index, entry] of entries.entries()) {
            const local = zip.subarray(entry.offset);
            const start = localDataStart(local) ?? -1;
            expect(local.subarray(start, start + entry.compressedSize)).toEqual(index === 0 ? dye : glint);
        }
    });

    test('a local header with its own extra field moves the data on', () => {
        const entries = readCentralDirectory(zip.subarray(findCentralDirectory(zip)?.offset));
        const second = entries[1];
        expect(second && localDataStart(zip.subarray(second.offset))).toBe(30 + (second?.name.length ?? 0) + 5);
    });

    test('bytes that are no zip give nothing', () => {
        const noise = new Uint8Array(64).fill(7);
        expect(findCentralDirectory(noise)).toBeUndefined();
        expect(readCentralDirectory(noise)).toEqual([]);
        expect(localDataStart(noise)).toBeUndefined();
        expect(localDataStart(new Uint8Array(10))).toBeUndefined();
    });
});
