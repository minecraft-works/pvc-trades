/**
 * Detects oxc-parser's native binding (knip's parser) being refused by Windows Smart App Control
 * (ADR-025). oxc-parser's napi-rs loader then falls back to `@oxc-parser/binding-wasm32-wasi` by
 * itself; this only lets run-knip.ts say so. Elsewhere, and always in CI, it is "not blocked".
 */
import { createRequire } from 'node:module';

/** Windows' text for ERROR_SYSTEM_INTEGRITY_POLICY_VIOLATION, which Node puts in the dlopen error */
const APPLICATION_CONTROL_MESSAGE = 'An Application Control policy has blocked this file';
const DLOPEN_FAILED = 'ERR_DLOPEN_FAILED';

/** What the detection needs to know, injectable for tests */
export interface OxcParserProbe {
    readonly ci: boolean;
    readonly platform: NodeJS.Platform;
    /** Loads the native binding; what it threw, or undefined if it loaded */
    readonly loadError: () => unknown;
}

/**
 * Whether oxc-parser's native binding cannot load because Windows Application Control (Smart App
 * Control) blocks it: dlopen fails with Application Control's message. False in CI.
 * @param probe - How to load the binding, and where
 * @returns True only for that block
 */
export function isOxcParserBlocked(probe: OxcParserProbe): boolean {
    if (probe.ci || probe.platform !== 'win32') {
        return false;
    }
    const error = probe.loadError();
    return error instanceof Error && 'code' in error && error.code === DLOPEN_FAILED && error.message.includes(APPLICATION_CONTROL_MESSAGE);
}

/**
 * Whether oxc-parser's native binding is blocked by Windows Smart App Control on this machine.
 * @returns True if knip parses with oxc-parser's WebAssembly build
 */
export function isOxcParserBlockedHere(): boolean {
    return isOxcParserBlocked({
        ci: process.env['CI'] !== undefined,
        platform: process.platform,
        loadError: () => {
            let loadError: unknown;
            try {
                createRequire(import.meta.url)(`@oxc-parser/binding-${process.platform}-${process.arch}-msvc`);
            } catch (error: unknown) {
                loadError = error;
            }
            return loadError;
        },
    });
}
