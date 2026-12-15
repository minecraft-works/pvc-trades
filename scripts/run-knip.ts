/**
 * Runs knip with the given arguments (such as --fix).
 *
 * Outside CI, Windows Smart App Control can refuse the unsigned native bindings knip loads
 * (ADR-025):
 * - oxc-parser's (knip parses with it): oxc-parser's loader then uses
 *   `@oxc-parser/binding-wasm32-wasi` (a devDependency pinned to oxc-parser's version,
 *   scripts/check-wasm-binding.ts) on its own, with the same results.
 * - oxc-resolver's (knip resolves modules with it): its WebAssembly build declares `cpu: wasm32`,
 *   so npm will not install it as a dependency. It is fetched once per oxc-resolver version into
 *   node_modules/.cache (`npm pack`, checked against the registry's integrity), and
 *   knip-wasi-resolver.ts, preloaded into knip, loads it and gives it the paths it understands.
 * Either way this says so in one line instead of Node's WASI ExperimentalWarning on stderr.
 */
import { spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

import { isOxcBindingBlockedHere } from './oxc-binding-blocked.js';
import { OXC_RESOLVER_WASI_VARIABLE } from './wasi-paths.js';

const KNIP_BIN = path.join('node_modules', 'knip', 'bin', 'knip.js');
const RESOLVER_WASI = '@oxc-resolver/binding-wasm32-wasi';

function run(command: string, commandArguments: readonly string[]): void {
    // npm is npm.cmd on Windows, which Node only starts through a shell: one command line (the
    // arguments are ours, without spaces), as a shell with separate arguments is deprecated
    const result = command === 'npm'
        ? spawnSync([command, ...commandArguments].join(' '), { stdio: 'inherit', shell: true })
        : spawnSync(command, commandArguments, { stdio: 'inherit' });
    if (result.status !== 0) {
        throw new Error(`${command} ${commandArguments.join(' ')} failed`);
    }
}

/**
 * oxc-resolver's WebAssembly loader for the installed oxc-resolver, fetched on first use.
 * @returns The absolute path of its `resolver.wasi.cjs`
 */
function resolverWasiLoader(): string {
    const manifest: unknown = JSON.parse(readFileSync(path.join('node_modules', 'oxc-resolver', 'package.json'), 'utf8'));
    const version = typeof manifest === 'object' && manifest !== null && 'version' in manifest ? String(manifest.version) : '';
    if (!/^\d+\.\d+\.\d+$/u.test(version)) {
        throw new Error('node_modules/oxc-resolver has no version: run npm ci');
    }
    const folder = path.join('node_modules', '.cache', 'oxc-resolver-wasi', version);
    const loader = path.join(folder, 'package', 'resolver.wasi.cjs');
    if (!existsSync(loader)) {
        console.log(`Fetching ${RESOLVER_WASI}@${version} into ${folder} (once per oxc-resolver version)`);
        mkdirSync(folder, { recursive: true });
        run('npm', ['pack', '--silent', `${RESOLVER_WASI}@${version}`, '--pack-destination', folder]);
        run('tar', ['-xzf', path.join(folder, `oxc-resolver-binding-wasm32-wasi-${version}.tgz`), '-C', folder]);
    }
    return path.resolve(loader);
}

const parserBlocked = isOxcBindingBlockedHere('oxc-parser');
const resolverBlocked = isOxcBindingBlockedHere('oxc-resolver');
const nodeArguments: string[] = [];
const environment = { ...process.env };
// stdout, not stderr: Windows PowerShell turns any stderr line of a native command into an error record
if (parserBlocked) {
    console.log("oxc-parser's native binding is blocked by Windows Smart App Control: knip parses with its WebAssembly build");
}
if (resolverBlocked) {
    console.log("oxc-resolver's native binding is blocked by Windows Smart App Control: knip resolves modules with its WebAssembly build");
    environment[OXC_RESOLVER_WASI_VARIABLE] = resolverWasiLoader();
    nodeArguments.push('--import', 'tsx', '--import', pathToFileURL(path.join(import.meta.dirname, 'knip-wasi-resolver.ts')).href);
}
if (parserBlocked || resolverBlocked) {
    nodeArguments.unshift('--disable-warning=ExperimentalWarning');
}

const result = spawnSync(process.execPath, [...nodeArguments, KNIP_BIN, ...process.argv.slice(2)], { stdio: 'inherit', env: environment });
process.exitCode = result.status ?? 1;
