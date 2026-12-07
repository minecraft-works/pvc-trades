/**
 * Checks, in ESLint, the type-aware rules that oxlint owns: the fallback of scripts/run-oxlint.ts when
 * Windows Smart App Control blocks tsgolint (ADR-025). eslint.config.js keeps those rules on while
 * TYPE_AWARE_IN_ESLINT_ENV is set, and the rule filter leaves out every other rule, which `lint:eslint`
 * checks already.
 */
import { createHash } from 'node:crypto';

import { ESLint, type Linter } from 'eslint';
import oxlint from 'eslint-plugin-oxlint';

/** Read by eslint.config.js */
export const TYPE_AWARE_IN_ESLINT_ENV = 'OXLINT_TYPE_AWARE_IN_ESLINT';
const OXLINT_CONFIG = './.oxlintrc.json';
/** The files of `npm run lint:eslint` */
const DEFAULT_PATTERNS = ['src/**/*.ts', 'scripts/**/*.ts', 'tests/**/*.ts', 'features/**/*.ts', 'tools/**/*.ts', 'workers/**/*.ts'];

/**
 * The rule names in ESLint configs.
 * @param configs - ESLint configs
 * @returns Their rule names
 */
function ruleIds(configs: readonly Linter.Config[]): Set<string> {
    return new Set(configs.flatMap((config) => Object.keys(config.rules ?? {})));
}

/**
 * The ESLint names of the rules oxlint checks only with tsgolint.
 * @returns Rule names such as `@typescript-eslint/no-floating-promises`
 */
async function typeAwareRuleIds(): Promise<Set<string>> {
    const withoutTypeAware = ruleIds(await oxlint.buildFromConfigFile(OXLINT_CONFIG, { typeAware: false }));
    const all = ruleIds(await oxlint.buildFromConfigFile(OXLINT_CONFIG));
    return new Set([...all].filter((rule) => !withoutTypeAware.has(rule)));
}

/**
 * Lints the given files (default: those of `lint:eslint`) with only the type-aware rules oxlint owns.
 * Prints the findings.
 * @param files - Files to lint; none for all
 * @param fix - Whether to apply fixes
 * @returns True if there are no errors
 */
export async function lintTypeAwareRulesInEslint(files: readonly string[], fix: boolean): Promise<boolean> {
    const rules = await typeAwareRuleIds();
    // The rule set is not part of ESLint's cache key: a cache per rule set
    const sortedRules = [...rules].toSorted((a, b) => a.localeCompare(b));
    const cacheKey = createHash('sha256').update(sortedRules.join(',')).digest('hex').slice(0, 12);
    process.env[TYPE_AWARE_IN_ESLINT_ENV] = '1';
    const eslint = new ESLint({
        fix,
        cache: true,
        cacheLocation: `node_modules/.cache/eslint-type-aware/${cacheKey}/`,
        errorOnUnmatchedPattern: false,
        ruleFilter: ({ ruleId }) => rules.has(ruleId),
        warnIgnored: false,
    });
    const results = await eslint.lintFiles(files.length > 0 ? [...files] : DEFAULT_PATTERNS);
    if (fix) {
        await ESLint.outputFixes(results);
    }
    const formatter = await eslint.loadFormatter('stylish');
    const output = await formatter.format(results);
    if (output !== '') {
        console.log(output);
    }
    return results.every((result) => result.errorCount === 0);
}
