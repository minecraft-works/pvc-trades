/**
 * Preloaded into knip by run-knip.ts (`node --import tsx --import <this>`) where Windows Smart App
 * Control blocks oxc-resolver's native binding (ADR-025). knip then resolves modules with the
 * resolver's WebAssembly build, a WASI program that only knows POSIX paths and, as published,
 * sees the drive as a folder named `C:\`, so every lookup fails. This gives it the drive as `/`
 * and translates the paths knip passes in and gets back (wasi-paths.ts).
 */
import { createRequire } from 'node:module';
import path from 'node:path';
import type { WASI, WASIOptions } from 'node:wasi';
import { isMainThread } from 'node:worker_threads';

import { OXC_RESOLVER_WASI_VARIABLE, toGuestOptions, toGuestPath, toHostPath } from './wasi-paths.js';

/** The part of oxc-resolver's result knip reads, and the rest as it came */
interface ResolveResult {
    readonly path?: string | undefined;
    readonly packageJsonPath?: string | undefined;
}

/** The part of oxc-resolver's ResolverFactory knip uses */
interface Resolver {
    sync(directory: string, specifier: string): ResolveResult;
    resolveFileSync(file: string, specifier: string): ResolveResult;
    async(directory: string, specifier: string): Promise<ResolveResult>;
    resolveFileAsync(file: string, specifier: string): Promise<ResolveResult>;
    clearCache(): void;
}

type ResolverFactory = new (options?: unknown) => Resolver;

/** What `require('node:wasi')` gives: its exports object, which the resolver reads WASI from */
interface WasiModule {
    WASI: typeof WASI;
}

/** What `require('oxc-resolver')` gives, as far as knip uses it */
interface ResolverModule {
    ResolverFactory: ResolverFactory;
}

const root = path.parse(process.cwd()).root;
const require = createRequire(import.meta.url);

function isWasiModule(value: unknown): value is WasiModule {
    return typeof value === 'object' && value !== null && 'WASI' in value && typeof value.WASI === 'function';
}

function isResolverModule(value: unknown): value is ResolverModule {
    return typeof value === 'object' && value !== null && 'ResolverFactory' in value && typeof value.ResolverFactory === 'function';
}

function toHost(result: ResolveResult): ResolveResult {
    return { ...result, path: toHostPath(result.path, root), packageJsonPath: toHostPath(result.packageJsonPath, root) };
}

function toGuest(value: string): string {
    return toGuestPath(value, root);
}

function guestResolverFactory(Native: ResolverFactory): ResolverFactory {
    return class GuestResolverFactory implements Resolver {
        readonly #native: Resolver;

        constructor(options?: unknown) {
            this.#native = new Native(toGuestOptions(options, root));
        }

        sync(directory: string, specifier: string): ResolveResult {
            return toHost(this.#native.sync(toGuest(directory), toGuest(specifier)));
        }

        resolveFileSync(file: string, specifier: string): ResolveResult {
            return toHost(this.#native.resolveFileSync(toGuest(file), toGuest(specifier)));
        }

        async async(directory: string, specifier: string): Promise<ResolveResult> {
            return toHost(await this.#native.async(toGuest(directory), toGuest(specifier)));
        }

        async resolveFileAsync(file: string, specifier: string): Promise<ResolveResult> {
            return toHost(await this.#native.resolveFileAsync(toGuest(file), toGuest(specifier)));
        }

        clearCache(): void {
            this.#native.clearCache();
        }
    };
}

// The WASI instances the resolver creates, also in its worker threads (they preload this too)
const wasi: unknown = require('node:wasi');
if (!isWasiModule(wasi)) {
    throw new Error('node:wasi has no WASI class');
}
const NativeWasi = wasi.WASI;
wasi.WASI = class extends NativeWasi {
    constructor(options: WASIOptions) {
        super({ ...options, preopens: { ...options.preopens, '/': root } });
    }
};

if (isMainThread) {
    const loader = process.env[OXC_RESOLVER_WASI_VARIABLE];
    if (loader === undefined) {
        throw new Error(`${OXC_RESOLVER_WASI_VARIABLE} is not set: run knip through scripts/run-knip.ts`);
    }
    // napi-rs loads this file instead of the native binding; oxc-parser reads the same variable, so
    // it is only set while oxc-resolver loads
    process.env['NAPI_RS_NATIVE_LIBRARY_PATH'] = loader;
    const resolver: unknown = createRequire(path.resolve('node_modules', 'knip', 'package.json'))('oxc-resolver');
    delete process.env['NAPI_RS_NATIVE_LIBRARY_PATH'];
    if (!isResolverModule(resolver)) {
        throw new Error('oxc-resolver has no ResolverFactory');
    }
    // knip imports oxc-resolver later and gets this same, already loaded module
    resolver.ResolverFactory = guestResolverFactory(resolver.ResolverFactory);
}
