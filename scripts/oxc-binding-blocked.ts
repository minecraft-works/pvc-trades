/**
 * Detects an oxc native binding knip loads, oxc-parser's (its parser) or oxc-resolver's (its
 * module resolution), being refused by Windows Smart App Control (ADR-025). run-knip.ts then says
 * so and runs knip on the binding's WebAssembly build. Elsewhere, and always in CI, it is
 * "not blocked".
 */
import { createRequire } from 'node:module';

/** Windows' text for ERROR_SYSTEM_INTEGRITY_POLICY_VIOLATION, which Node puts in the dlopen error */
const APPLICATION_CONTROL_MESSAGE = 'An Application Control policy has blocked this file';
const DLOPEN_FAILED = 'ERR_DLOPEN_FAILED';

/** The oxc packages knip loads a native binding of */
export type OxcPackage = 'oxc-parser' | 'oxc-resolver';

/** What the detection needs to know, injectable for tests */
export interface BindingProbe {
    readonly ci: boolean;
    readonly platform: NodeJS.Platform;
    /** Loads the native binding; what it threw, or undefined if it loaded */
    readonly loadError: () => unknown;
}

/**
 * Whether a native binding cannot load because Windows Application Control (Smart App Control)
 * blocks it: dlopen fails with Application Control's message. False in CI.
 * @param probe - How to load the binding, and where
 * @returns True only for that block
 */
export function isBindingBlocked(probe: BindingProbe): boolean {
    if (probe.ci || probe.platform !== 'win32') {
        return false;
    }
    const error = probe.loadError();
    return error instanceof Error && 'code' in error && error.code === DLOPEN_FAILED && error.message.includes(APPLICATION_CONTROL_MESSAGE);
}

/**
 * Whether an oxc package's native binding is blocked by Windows Smart App Control on this machine.
 * @param name - oxc-parser or oxc-resolver
 * @returns True if knip has to use its WebAssembly build
 */
export function isOxcBindingBlockedHere(name: OxcPackage): boolean {
    return isBindingBlocked({
        ci: process.env['CI'] !== undefined,
        platform: process.platform,
        loadError: () => {
            let loadError: unknown;
            try {
                createRequire(import.meta.url)(`@${name}/binding-${process.platform}-${process.arch}-msvc`);
            } catch (error: unknown) {
                loadError = error;
            }
            return loadError;
        },
    });
}
