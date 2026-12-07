/**
 * Keeps `@oxc-parser/binding-wasm32-wasi`, the WebAssembly build oxc-parser falls back to where
 * Windows Smart App Control blocks its native binding (ADR-025), on exactly the version of the
 * oxc-parser that knip installs: a binding from another release may not match its parser.
 */
import * as v from 'valibot';

export const WASM_BINDING = '@oxc-parser/binding-wasm32-wasi';
const PARSER = 'oxc-parser';

const PackageJsonSchema = v.looseObject({ devDependencies: v.optional(v.record(v.string(), v.string()), {}) });
const LockfileSchema = v.looseObject({ packages: v.record(v.string(), v.looseObject({ version: v.optional(v.string()) })) });

/**
 * The problems with the binding's version, if any.
 * @param packageJson - package.json, parsed
 * @param lockfile - package-lock.json, parsed
 * @returns One message per problem; empty when the binding matches oxc-parser
 */
export function findWasmBindingDrift(packageJson: unknown, lockfile: unknown): string[] {
    const manifest = v.safeParse(PackageJsonSchema, packageJson);
    const lock = v.safeParse(LockfileSchema, lockfile);
    if (!manifest.success || !lock.success) {
        return ['package.json or package-lock.json is not in the expected format'];
    }
    const entries = Object.entries(lock.output.packages);
    const parserVersions = new Set(entries.filter(([key]) => key.endsWith(`node_modules/${PARSER}`)).map(([, entry]) => entry.version));
    const [parserVersion, ...otherVersions] = [...parserVersions];
    if (parserVersion === undefined) {
        return [`${PARSER} is no longer installed: remove ${WASM_BINDING} from devDependencies`];
    }
    if (otherVersions.length > 0) {
        return [`several ${PARSER} versions are installed (${[...parserVersions].join(', ')}): ${WASM_BINDING} can only match one`];
    }
    const fix = `run: npm install -D -E ${WASM_BINDING}@${parserVersion}`;
    const problems: string[] = [];
    const declared = manifest.output.devDependencies[WASM_BINDING];
    if (declared !== parserVersion) {
        problems.push(`package.json pins ${WASM_BINDING} to ${declared ?? 'nothing'}, ${PARSER} is ${parserVersion}: ${fix}`);
    }
    const locked = lock.output.packages[`node_modules/${WASM_BINDING}`]?.version;
    if (locked !== parserVersion) {
        problems.push(`package-lock.json has ${WASM_BINDING} ${locked ?? 'missing'}, ${PARSER} is ${parserVersion}: ${fix}`);
    }
    return problems;
}
