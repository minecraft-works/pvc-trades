/**
 * Paths between Windows and oxc-resolver's WebAssembly build (ADR-025). That build is a WASI
 * program: it only knows POSIX paths (`/Users/me/repo`), while knip hands it Windows ones
 * (`C:\Users\me\repo`, `C:/Users/me/repo`). knip-wasi-resolver.ts maps the drive the repository
 * is on to the WASI root `/` and translates every path on the way in and out with these.
 */

const WINDOWS_ABSOLUTE = /^[A-Za-z]:[/\\]/u;

/** The variable run-knip.ts names oxc-resolver's WebAssembly loader (`resolver.wasi.cjs`) in */
export const OXC_RESOLVER_WASI_VARIABLE = 'KNIP_OXC_RESOLVER_WASI';

/**
 * A host path as the WASI resolver sees it: the drive of `root` becomes `/`, separators `/`.
 * @param value - A path or specifier; anything else (relative, a package name, another drive) stays
 * @param root - The mapped drive's root, e.g. `C:\`
 * @returns The guest path
 */
export function toGuestPath(value: string, root: string): string {
    if (!WINDOWS_ABSOLUTE.test(value) || value.slice(0, 2).toLowerCase() !== root.slice(0, 2).toLowerCase()) {
        return value;
    }
    return `/${value.slice(3).replaceAll('\\', '/')}`;
}

/**
 * A path the WASI resolver returned, on the host: `/…` is on the mapped drive.
 * @param value - The guest path, if any
 * @param root - The mapped drive's root, e.g. `C:\`
 * @returns The host path with `/` separators (as knip keeps them), or the value as it was
 */
export function toHostPath<T extends string | undefined>(value: T, root: string): T | string {
    return typeof value === 'string' && value.startsWith('/') ? `${root.slice(0, 2)}${value}` : value;
}

/**
 * Resolver options with every host path in them as the guest sees it (`tsconfig.configFile`,
 * `roots`, `alias` targets, …).
 * @param value - Options, or any part of them
 * @param root - The mapped drive's root, e.g. `C:\`
 * @returns A copy with the paths translated
 */
export function toGuestOptions(value: unknown, root: string): unknown {
    if (typeof value === 'string') {
        return toGuestPath(value, root);
    }
    if (Array.isArray(value)) {
        return value.map((item: unknown) => toGuestOptions(item, root));
    }
    if (typeof value === 'object' && value !== null) {
        return Object.fromEntries(Object.entries(value).map(([key, item]) => [key, toGuestOptions(item, root)]));
    }
    return value;
}
