/**
 * Detects a tsgolint binary (oxlint's type-aware rules) that Windows Smart App Control refuses to
 * start (ADR-025). Only that signature counts: elsewhere, and always in CI, tsgolint is "not blocked",
 * so any failure stays a failure.
 */
import { spawnSync } from 'node:child_process';
import { createRequire } from 'node:module';

/** Windows ERROR_SYSTEM_INTEGRITY_POLICY_VIOLATION: "An Application Control policy has blocked this file" */
export const APPLICATION_CONTROL_BLOCKED = 4551;
/** How Node reports a start refused by Windows (UNKNOWN is errno -4094: libuv has no name for it) */
const REFUSED_START_CODES = new Set(['UNKNOWN', 'EPERM', 'EACCES']);
const PROBE_TIMEOUT_MS = 10_000;

/** What the detection needs to know, injectable for tests */
export interface TsgolintProbe {
    readonly ci: boolean;
    readonly platform: NodeJS.Platform;
    /** Starts tsgolint; the error code if it could not start */
    readonly startError: () => string | undefined;
    /** Exit status of cmd.exe starting tsgolint: Windows' own reason for a refused start */
    readonly shellStatus: () => number | null;
}

/**
 * Whether tsgolint cannot start because Windows Application Control (Smart App Control) blocks it:
 * the start fails with UNKNOWN/EPERM/EACCES and Windows reports the policy violation. False in CI.
 * @param probe - How to start tsgolint, and where
 * @returns True only for that block
 */
export function isTsgolintBlocked(probe: TsgolintProbe): boolean {
    if (probe.ci || probe.platform !== 'win32') {
        return false;
    }
    const code = probe.startError();
    return code !== undefined && REFUSED_START_CODES.has(code) && probe.shellStatus() === APPLICATION_CONTROL_BLOCKED;
}

/**
 * The code of a spawn error.
 * @param error - The error, if any
 * @returns Its code ('' without one), or undefined without an error
 */
function errorCode(error: Error | undefined): string | undefined {
    if (error === undefined) {
        return undefined;
    }
    return 'code' in error && typeof error.code === 'string' ? error.code : '';
}

/**
 * Finds the tsgolint executable for this platform.
 * @returns Its path, or undefined if it is not installed
 */
function resolveTsgolint(): string | undefined {
    try {
        return createRequire(import.meta.url).resolve(`@oxlint-tsgolint/${process.platform}-${process.arch}/tsgolint.exe`);
    } catch {
        // Not installed: oxlint reports that itself
        return undefined;
    }
}

/**
 * Whether tsgolint is blocked by Windows Smart App Control on this machine (see isTsgolintBlocked).
 * @returns True if oxlint has to leave its type-aware rules to ESLint
 */
export function isTsgolintBlockedHere(): boolean {
    const executable = process.platform === 'win32' ? resolveTsgolint() : undefined;
    if (executable === undefined) {
        return false;
    }
    return isTsgolintBlocked({
        ci: process.env['CI'] !== undefined,
        platform: process.platform,
        startError: () => errorCode(spawnSync(executable, ['--help'], { stdio: 'ignore', timeout: PROBE_TIMEOUT_MS }).error),
        shellStatus: () => spawnSync(process.env['ComSpec'] ?? String.raw`C:\Windows\System32\cmd.exe`, ['/d', '/c', executable, '--help'], { stdio: 'ignore', timeout: PROBE_TIMEOUT_MS }).status,
    });
}
