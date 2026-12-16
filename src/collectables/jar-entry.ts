/**
 * Reading single files out of the game's jar (a zip) without downloading it
 * (ADR-057): the generator script reads the jar's central directory once to
 * learn where each texture lies, and the page asks Mojang for just those
 * bytes with a Range request and finds the file's data behind its local
 * header. Pure: bytes in, numbers out; inflating is left to the caller.
 *
 * @module collectables/jar-entry
 */

/** Where the central directory is, from the end of the zip */
export interface CentralDirectoryPlace {
    readonly offset: number;
    readonly size: number;
}

/** A file in the central directory */
export interface JarEntry {
    readonly name: string;
    /** 0 stored, 8 deflated */
    readonly method: number;
    readonly compressedSize: number;
    /** Where its local header starts */
    readonly offset: number;
}

const END_SIGNATURE = 0x06_05_4B_50;
const ENTRY_SIGNATURE = 0x02_01_4B_50;
const LOCAL_SIGNATURE = 0x04_03_4B_50;
const END_RECORD_SIZE = 22;
const ENTRY_HEADER_SIZE = 46;

/** Bytes of a local header before its name: read this many plus the name and a little extra to find the data */
export const LOCAL_HEADER_SIZE = 30;

/**
 * Where the central directory lies, from the zip's last bytes
 * @param tail - The zip's last bytes (up to 64 kB and 22 more: the end record and its comment)
 * @returns Its offset and size, or undefined when the tail holds no end record
 */
export function findCentralDirectory(tail: Uint8Array): CentralDirectoryPlace | undefined {
    const view = new DataView(tail.buffer, tail.byteOffset, tail.byteLength);
    for (let at = tail.byteLength - END_RECORD_SIZE; at >= 0; at--) {
        if (view.getUint32(at, true) === END_SIGNATURE) {
            return { size: view.getUint32(at + 12, true), offset: view.getUint32(at + 16, true) };
        }
    }
    return undefined;
}

/**
 * The files the central directory lists
 * @param directory - The central directory's bytes
 * @returns Its entries, in order; stops at the first record that isn't one
 */
export function readCentralDirectory(directory: Uint8Array): readonly JarEntry[] {
    const view = new DataView(directory.buffer, directory.byteOffset, directory.byteLength);
    const decoder = new TextDecoder();
    const entries: JarEntry[] = [];
    let at = 0;
    while (at + ENTRY_HEADER_SIZE <= directory.byteLength && view.getUint32(at, true) === ENTRY_SIGNATURE) {
        const nameLength = view.getUint16(at + 28, true);
        const extraLength = view.getUint16(at + 30, true);
        const commentLength = view.getUint16(at + 32, true);
        entries.push({
            name: decoder.decode(directory.subarray(at + ENTRY_HEADER_SIZE, at + ENTRY_HEADER_SIZE + nameLength)),
            method: view.getUint16(at + 10, true),
            compressedSize: view.getUint32(at + 20, true),
            offset: view.getUint32(at + 42, true),
        });
        at += ENTRY_HEADER_SIZE + nameLength + extraLength + commentLength;
    }
    return entries;
}

/**
 * Where a file's data starts in bytes read from its local header on
 * @param bytes - Bytes from the start of its local header
 * @returns The data's start in `bytes`, or undefined when they don't start with a local header
 */
export function localDataStart(bytes: Uint8Array): number | undefined {
    if (bytes.byteLength < LOCAL_HEADER_SIZE) { return undefined; }
    const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
    if (view.getUint32(0, true) !== LOCAL_SIGNATURE) { return undefined; }
    return LOCAL_HEADER_SIZE + view.getUint16(26, true) + view.getUint16(28, true);
}
