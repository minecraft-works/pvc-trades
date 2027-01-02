import js from '@eslint/js';
import tseslint from 'typescript-eslint';
import unicorn from 'eslint-plugin-unicorn';
import sonarjs from 'eslint-plugin-sonarjs';
import unusedImports from 'eslint-plugin-unused-imports';
import simpleImportSort from 'eslint-plugin-simple-import-sort';
import functional from 'eslint-plugin-functional';
import jsdoc from 'eslint-plugin-jsdoc';
import regexp from 'eslint-plugin-regexp';
import oxlint from 'eslint-plugin-oxlint';
import { spawnSync } from 'node:child_process';

// oxlint can run here. Outside CI an OS policy (e.g. Windows Smart App Control) may block its native
// binary; scripts/run-oxlint.ts then skips it, and ESLint keeps oxlint's rules on instead (ADR-025).
const oxlintRuns = process.env.CI !== undefined
    || spawnSync(process.execPath, ['node_modules/oxlint/bin/oxlint', '--version'], { stdio: 'ignore' }).status === 0;
// Set by scripts/eslint-type-aware.ts, which scripts/run-oxlint.ts runs when Smart App Control blocks
// only tsgolint: ESLint then checks oxlint's type-aware rules (ADR-025)
const oxlintTypeAware = process.env.OXLINT_TYPE_AWARE_IN_ESLINT !== '1';

// Mutation guards — ban common AI drift patterns
const MUTATION_GUARD_SELECTORS = [
    {
        selector: 'UnaryExpression[operator="delete"]',
        message: 'Use object spread or Map.delete() instead of delete operator.'
    },
    {
        selector: 'CallExpression[callee.property.name="sort"][arguments.length=0]',
        message: 'Always pass an explicit comparator to .sort() — bare sort mutates and is locale-dependent.'
    },
    {
        selector: 'CallExpression[callee.object.name="Object"][callee.property.name="assign"]',
        message: 'Use object spread { ...a, ...b } instead of Object.assign().'
    }
];

// String HTML — shop data is untrusted; lit-html templates escape interpolated values
const STRING_HTML_SELECTORS = [
    {
        selector: 'AssignmentExpression > MemberExpression.left[property.name=/^(innerHTML|outerHTML)$/]',
        message: 'Do not build HTML strings: render a lit-html `html` template (replaceContent() / render() from src/rendering/render.ts), or use textContent / replaceChildren().'
    },
    {
        selector: 'CallExpression[callee.property.name="insertAdjacentHTML"]',
        message: 'Do not build HTML strings: render a lit-html `html` template (replaceContent() / render() from src/rendering/render.ts), or use append() / before() / after().'
    }
];

// sonarjs/no-wildcard-import takes no options; this copy allows the modules listed in its option
// (a relative path matches its file name), for Valibot's documented `import * as v from 'valibot'`
// and its counterpart `import * as g from '../guards.js'` (ADR-039), which bundlers tree-shake
const local = {
    rules: {
        'no-wildcard-import': {
            meta: {
                type: 'suggestion',
                schema: [{ type: 'array', items: { type: 'string' } }],
                messages: { wildcard: 'Explicitly {{xPort}} the specific member needed.' }
            },
            create(context) {
                const allowed = context.options[0] ?? [];
                return {
                    ImportNamespaceSpecifier(node) {
                        const source = node.parent.source.value;
                        if (!allowed.some((name) => source === name || source.endsWith(`/${name}`))) {
                            context.report({ node, messageId: 'wildcard', data: { xPort: 'import' } });
                        }
                    },
                    ExportAllDeclaration(node) {
                        context.report({ node, messageId: 'wildcard', data: { xPort: 'export' } });
                    }
                };
            }
        }
    }
};

export default tseslint.config(
    // Ignore generated and build files
    {
        ignores: [
            '.features-gen/**',
            '.stryker-tmp/**',
            'dist/**',
            'docs/api/**',
            'reports/**',
            'test-results/**',
            'playwright-report/**',
            'node_modules/**',
            '*.cjs',
            '*.config.js',
            '*.config.ts',
            '*.config.mjs',
            'eslint.config.js'
        ]
    },
    js.configs.recommended,
    ...tseslint.configs.strictTypeChecked,
    ...tseslint.configs.stylisticTypeChecked,
    unicorn.configs.recommended,
    sonarjs.configs.recommended,
    regexp.configs['flat/recommended'],
    {
        // Rules added to the Unicorn and SonarJS recommended presets in later major versions.
        // The project's conventions are defined by the explicit rules further below.
        rules: {
            'unicorn/consistent-boolean-name': 'off',
            'unicorn/consistent-class-member-order': 'off',
            'unicorn/consistent-compound-words': 'off',
            'unicorn/isolated-functions': 'off',
            'unicorn/max-nested-calls': 'off',
            'unicorn/no-asterisk-prefix-in-documentation-comments': 'off',
            'unicorn/no-break-in-nested-loop': 'off',
            'unicorn/no-computed-property-existence-check': 'off',
            'unicorn/no-declarations-before-early-exit': 'off',
            'unicorn/no-global-object-property-assignment': 'off',
            'unicorn/no-magic-escape-sequences': 'off',
            'unicorn/no-negated-array-predicate': 'off',
            'unicorn/no-non-function-verb-prefix': 'off',
            'unicorn/no-top-level-assignment-in-function': 'off',
            'unicorn/no-top-level-side-effects': 'off',
            'unicorn/no-unnecessary-array-flat-map': 'off',
            'unicorn/no-unnecessary-parameters': 'off',
            'unicorn/no-unreadable-for-of-expression': 'off',
            'unicorn/no-useless-template-literals': 'off',
            'unicorn/operator-assignment': 'off',
            'unicorn/prefer-await': 'off',
            'unicorn/prefer-combined-guards': 'off',
            'unicorn/prefer-continue': 'off',
            'unicorn/prefer-direct-iteration': 'off',
            'unicorn/prefer-dom-node-html-methods': 'off',
            'unicorn/prefer-dom-node-replace-children': 'off',
            'unicorn/prefer-early-return': 'off',
            'unicorn/prefer-global-number-constants': 'off',
            'unicorn/prefer-hoisting-branch-code': 'off',
            'unicorn/prefer-iterator-to-array': 'off',
            'unicorn/prefer-minimal-ternary': 'off',
            'unicorn/prefer-number-coercion': 'off',
            'unicorn/prefer-number-is-safe-integer': 'off',
            'unicorn/prefer-object-iterable-methods': 'off',
            'unicorn/prefer-options-parameter': 'off',
            'unicorn/prefer-private-class-fields': 'off',
            'unicorn/prefer-set-methods': 'off',
            'unicorn/prefer-short-escape-sequences': 'off',
            'unicorn/prefer-simple-condition-first': 'off',
            'unicorn/prefer-single-replace': 'off',
            'unicorn/prefer-string-coercion': 'off',
            'unicorn/prefer-unicode-code-point-escapes': 'off',
            'unicorn/require-css-escape': 'off',
            'unicorn/single-line-block-comment-style': 'off',
            'sonarjs/no-fixed-wait-in-tests': 'off',
            'sonarjs/no-floating-point-equality': 'off',
            'sonarjs/parameterized-tests': 'off',
            'sonarjs/prefer-specific-assertions': 'off'
        }
    },
    {
        plugins: {
            'unused-imports': unusedImports,
            'simple-import-sort': simpleImportSort,
            functional,
            jsdoc,
            local
        },
        languageOptions: {
            ecmaVersion: 2022,
            sourceType: 'module',
            parserOptions: {
                projectService: true,
                tsconfigRootDir: import.meta.dirname
            },
            globals: {
                window: 'readonly',
                document: 'readonly',
                fetch: 'readonly',
                console: 'readonly',
                process: 'readonly',
                requestAnimationFrame: 'readonly',
                clearInterval: 'readonly',
                setInterval: 'readonly',
                globalThis: 'readonly'
            }
        },
        rules: {
            // Unused imports with autofix
            'unused-imports/no-unused-imports': 'error',
            'unused-imports/no-unused-vars': ['error', {
                vars: 'all',
                varsIgnorePattern: '^_',
                args: 'after-used',
                argsIgnorePattern: '^_'
            }],
            '@typescript-eslint/no-unused-vars': 'off', // Handled by unused-imports

            'no-console': 'off',
            'eqeqeq': 'error',
            'curly': 'error',
            'no-var': 'error',
            'prefer-const': 'error',
            'no-multiple-empty-lines': ['error', { max: 1 }],
            'semi': ['error', 'always'],
            'quotes': ['error', 'single', { avoidEscape: true }],

            // Import sorting and deduplication
            'simple-import-sort/imports': 'error',
            'simple-import-sort/exports': 'error',

            // Zero any in production (vibe-coding-quality guard rail)
            '@typescript-eslint/no-explicit-any': 'error',

            // Immutability (functional plugin) — core vibe-coding drift guard
            'functional/immutable-data': ['error', {
                ignoreImmediateMutation: true,
                ignoreAccessorPattern: ['**.dataset.**', '**.style.**', '**.classList.**', '**.textContent', '**.scrollTop', '**.value']
            }],
            'functional/no-let': ['error', { allowInForLoopInit: true }],
            'functional/prefer-immutable-types': ['error', {
                enforcement: 'ReadonlyShallow',
                variables: {
                    // Valibot schema consts, default config objects, caches, and debug loggers
                    // are module-level mutable by design (third-party Valibot types, intentional caches)
                    ignoreNamePattern: ['[A-Z]\\w*Schema$', '^DEFAULT_\\w+$', '\\w*[Cc]ache$', '^debug[A-Z]', '^__nav'],
                    // Explicit module-level variables whose annotated type is a mutable builder
                    // (Map, Set, Record, or array). Covered for implicit-type variables below.
                    ignoreTypePattern: ['\\[\\]', '^Map<', '^Set<', '^Record<'],
                    // Local variables inside functions are builder accumulators (arrays, Maps, Sets)
                    // that cannot use readonly because they are mutated before being returned.
                    ignoreInFunctions: true,
                },
                parameters: {
                    // Skip parameters whose type is inferred (e.g. arrow-function callback args).
                    ignoreInferredTypes: true,
                    // Mutable Map parameters: item-values.ts helpers call .set() on them.
                    // number[] / number[][] are algorithm-internal in route-optimizer.ts.
                    ignoreTypePattern: ['^Map<', '^number\\[\\]$', '^number\\[\\]\\[\\]$'],
                },
                returnTypes: {
                    // Inferred return types (helpers, callbacks) don't need explicit readonly annotation.
                    ignoreInferredTypes: true,
                    // DOM element return types are inherently mutable — getElement returns live HTMLElement refs.
                    // Also covers generic type param T when T extends HTMLElement (interface property signatures).
                    ignoreNamePattern: ['^getElement$'],
                    ignoreTypePattern: ['^number\\[\\]$', '^number\\[\\]\\[\\]$', '^[A-Z]$'],
                },
            }],
            'functional/no-return-void': 'off',
            'functional/no-classes': 'off',
            'functional/no-mixed-types': 'off',
            'functional/no-promise-reject': 'off',
            'functional/no-throw-statements': 'off',
            'functional/prefer-property-signatures': 'error',
            'functional/prefer-tacit': 'error',

            // JSDoc enforcement — all exported functions must be documented
            'jsdoc/require-jsdoc': ['error', {
                publicOnly: true,
                require: { FunctionDeclaration: true, ArrowFunctionExpression: false, MethodDefinition: false }
            }],
            'jsdoc/require-description': ['error', { descriptionStyle: 'body' }],
            'jsdoc/require-returns': 'error',
            'jsdoc/require-param': 'warn',
            'jsdoc/require-param-description': 'error',
            'jsdoc/check-param-names': 'error',
            'jsdoc/check-types': 'error',
            'jsdoc/no-undefined-types': 'error',

            // Regex quality
            'regexp/no-misleading-capturing-group': 'error',
            'regexp/no-super-linear-backtracking': 'error',
            'regexp/prefer-named-capture-group': 'error',
            'regexp/no-empty-character-class': 'error',
            'regexp/no-useless-backreference': 'error',

            // Mutation guards — ban common AI drift patterns
            'no-restricted-syntax': ['error', ...MUTATION_GUARD_SELECTORS],

            // Complexity rules - STRICT
            'complexity': ['error', { max: 12 }],
            'max-depth': ['error', { max: 4 }],
            // File and function size: `npm run lint:size` with its baseline (ADR-052), not a linter rule
            'max-params': ['error', { max: 5 }],
            'max-nested-callbacks': ['error', { max: 3 }],

            // SonarJS - STRICT
            'sonarjs/cognitive-complexity': ['error', 15],
            'sonarjs/no-duplicate-string': ['error', { threshold: 4 }],
            'sonarjs/no-identical-functions': 'error',
            'sonarjs/no-collapsible-if': 'error',
            'sonarjs/no-nested-switch': 'error',
            'sonarjs/no-inconsistent-returns': 'error',
            'sonarjs/no-redundant-parentheses': 'error',
            'sonarjs/no-wildcard-import': 'off',
            'local/no-wildcard-import': ['error', ['valibot', 'guards.js']],
            'sonarjs/prefer-immediate-return': 'error',
            'sonarjs/prefer-object-literal': 'error',
            'sonarjs/nested-control-flow': 'error',
            'sonarjs/max-union-size': 'error',
            'sonarjs/shorthand-property-grouping': 'error',
            'sonarjs/too-many-break-or-continue-in-loop': 'error',
            'sonarjs/bool-param-default': 'error',

            // Unicorn - STRICT with minimal necessary adjustments
            'unicorn/filename-case': ['error', { cases: { kebabCase: true, camelCase: true } }],
            'unicorn/name-replacements': ['error', { replacements: { deps: false } }],
            // Conflicts with the project's early-return convention (see the development guide)
            'unicorn/prefer-ternary': 'off',
            'unicorn/no-null': 'error',
            'unicorn/no-array-reduce': 'error',
            'unicorn/no-for-each': 'error',
            'unicorn/prefer-query-selector': 'error',
            'unicorn/prefer-module': 'error',
            'unicorn/prefer-top-level-await': 'error',
            'unicorn/consistent-function-scoping': 'error',
            'unicorn/no-array-callback-reference': 'error',
            'unicorn/prefer-global-this': 'error',

            // Type-checked rules — bumped to error for strictTypeChecked
            '@typescript-eslint/no-non-null-assertion': 'error',
            '@typescript-eslint/restrict-template-expressions': ['error', {
                allowNumber: true,
                allowBoolean: true
            }],
            '@typescript-eslint/no-unnecessary-condition': 'error',
            // Downgraded: getElement<T> pattern uses T only in return position but provides caller convenience
            '@typescript-eslint/no-unnecessary-type-parameters': 'error',
            '@typescript-eslint/no-confusing-void-expression': 'off',
            '@typescript-eslint/restrict-plus-operands': ['error', {
                allowNumberAndString: true
            }],
            '@typescript-eslint/no-misused-spread': 'error',
            '@typescript-eslint/no-floating-promises': 'error',
            '@typescript-eslint/no-misused-promises': 'error',
            '@typescript-eslint/require-await': 'error',
            '@typescript-eslint/no-unnecessary-type-assertion': 'error',
            '@typescript-eslint/use-unknown-in-catch-callback-variable': 'error',
            '@typescript-eslint/no-deprecated': 'error',
            // Same check as @typescript-eslint/no-deprecated, and the slowest rule in the set
            'sonarjs/deprecation': 'off',
            // Readonly fields in classes (stores)
            '@typescript-eslint/prefer-readonly': 'error',
            // Force import type for type-only imports (tree-shaking + clarity)
            '@typescript-eslint/consistent-type-imports': ['error', { prefer: 'type-imports', fixStyle: 'inline-type-imports' }],
            '@typescript-eslint/consistent-type-exports': 'error',
            // Ban unsafe type assertions — #1 AI escape hatch
            '@typescript-eslint/no-unsafe-type-assertion': 'error',

            // Prefer nullish coalescing over ||, optional chains over &&-guards
            '@typescript-eslint/prefer-nullish-coalescing': 'error',
            '@typescript-eslint/prefer-optional-chain': 'error'
        }
    },
    // Production code renders DOM with lit-html instead of HTML strings (tests may read/write innerHTML)
    {
        files: ['src/**/*.ts'],
        ignores: ['src/**/*.test.ts'],
        rules: {
            'no-restricted-syntax': ['error', ...MUTATION_GUARD_SELECTORS, ...STRING_HTML_SELECTORS]
        }
    },
    // Stores intentionally mutate state (ADR-005: class-based store pattern)
    {
        files: ['src/stores/**/*.ts'],
        rules: {
            'functional/immutable-data': 'off',
            'functional/no-let': 'off',
            'functional/prefer-immutable-types': 'off',
            'functional/prefer-property-signatures': 'off',
            '@typescript-eslint/prefer-readonly': 'off',
            '@typescript-eslint/no-unsafe-type-assertion': 'off',
            'unicorn/no-null': 'off',
            'no-restricted-syntax': 'off'
        }
    },
    // The telemetry reporter keeps small mutable state (the error buffer, the events of a page view)
    {
        files: ['src/telemetry/batch.ts', 'src/telemetry/error-buffer.ts', 'src/telemetry/rum.ts', 'src/telemetry/session.ts', 'src/telemetry/vitals-queue.ts'],
        rules: {
            'functional/immutable-data': 'off',
            'functional/no-let': 'off',
            'functional/prefer-immutable-types': 'off',
            'functional/prefer-tacit': 'off'
        }
    },
    // The guards (ADR-039) fill the validated copy of an object key by key
    {
        files: ['src/guards.ts'],
        rules: {
            'functional/immutable-data': 'off',
            'functional/prefer-immutable-types': 'off'
        }
    },
    // Device sync keeps state like the stores (ADR-005, ADR-045): the engine's entries, the socket, the dialog
    {
        files: ['src/sync/**/*.ts'],
        ignores: ['src/sync/**/*.test.ts'],
        rules: {
            'functional/immutable-data': 'off',
            'functional/no-let': 'off',
            'functional/prefer-immutable-types': 'off',
            'functional/prefer-tacit': 'off',
            '@typescript-eslint/prefer-readonly': 'off'
        }
    },
    // UI/DOM modules legitimately mutate DOM elements and local state
    {
        files: [
            'src/main.ts',
            'src/app/**/*.ts',
            'src/cart/**/*.ts',
            'src/dialogs/**/*.ts',
            'src/favorites/**/*.ts',
            'src/bookmarks/bookmarks-ui-view.ts',
            'src/bookmarks/bookmarks-dialog.ts',
            'src/bookmarks/bookmark-form-view.ts',
            'src/map/**/*.ts',
            'src/navigation/**/*.ts',
            'src/rendering/**/*.ts',
            'src/quick-search/**/*.ts',
            'src/history/price-history-view.ts',
            'src/bulk/bulk-dialog.ts',
            'src/bulk/bulk-amount-view.ts',
            'src/bulk/bulk-plan-view.ts',
            'src/bulk/bulk-sell-view.ts',
            'src/bulk/bulk-chips-view.ts',
            // Map art (ADR-049): the view draws on canvases, the client caches, the marks hold the rows' check, the page shows over the trades
            'src/map-art/map-art-view.ts',
            'src/map-art/map-art-client.ts',
            'src/map-art/map-art-marks.ts',
            'src/map-art/map-art-rows.ts',
            'src/map-art/map-art-page.ts',
            'src/map-art/map-art-page-view.ts',
            'src/map-art/map-art-page-loader.ts',
            'src/map-art/map-art-cards.ts',
            // The photos drawn a batch at a time, as the view scrolls, and the cancellable paint queue
            'src/map-art/map-art-batches-view.ts',
            'src/map-art/map-art-reveal-view.ts',
            'src/map-art/map-art-paint-queue.ts',
            'src/map-art/map-art-placed-view.ts',
            // Arranging by hand: a dialog's state, the page's arrange mode, the requests with this browser's token
            'src/map-art/map-art-arrange.ts',
            'src/map-art/map-art-arrange-view.ts',
            'src/map-art/map-art-arrange-mode.ts',
            'src/map-art/map-art-arrange-api.ts',
            'src/map-art/map-art-viewer.ts',
            // The viewer's zoom and pan: a picture's view and the pointers on it
            'src/map-art/map-art-zoom-view.ts',
            'src/map-art/map-art-sort-menu.ts',
            // Groups made by hand: dragging photos between groups
            'src/map-art/map-art-group-edit.ts',
            // Stacks of near copies: their buttons, and a copy painted with its differences marked
            'src/map-art/map-art-stack-view.ts',
            'src/map-art/map-art-differences-view.ts',
            // Collectables (ADR-057): the view, its icons, the texture fetches with their cache, and the sources loaded once
            'src/collectables/collectables-page.ts',
            'src/collectables/collectables-page-view.ts',
            'src/collectables/collectables-page-loader.ts',
            'src/collectables/collectable-sources-loader.ts',
            'src/collectables/item-icon-view.ts',
            'src/collectables/item-map-icon-view.ts',
            'src/collectables/texture-loader.ts',
            // Data loaded once by key, its failures forgotten (ADR-067): a cache is state
            'src/load-cache.ts'
        ],
        rules: {
            'functional/immutable-data': 'off',
            'functional/no-let': 'off',
            'functional/prefer-immutable-types': 'off',
            'functional/prefer-tacit': 'off',
            '@typescript-eslint/prefer-readonly': 'off',
            '@typescript-eslint/no-unnecessary-type-parameters': 'off',
            '@typescript-eslint/no-unsafe-type-assertion': 'off',
            'local/no-wildcard-import': 'off',
            'sonarjs/bool-param-default': 'off',
            'unicorn/no-array-callback-reference': 'off',
            'unicorn/no-array-method-this-argument': 'off'
        }
    },
    // Vite requires this exact global interface name to type `import.meta.env`
    {
        files: ['src/vite-environment.d.ts'],
        rules: {
            'unicorn/name-replacements': 'off'
        }
    },
    // tile-loader.ts uses CDN Leaflet with `declare const L: typeof import('leaflet')`
    // which is a value-declaration pattern that consistent-type-imports flags incorrectly
    {
        files: ['src/map/tile-loader.ts'],
        rules: {
            '@typescript-eslint/consistent-type-imports': 'off'
        }
    },
    // Computation modules build data structures imperatively (Maps, arrays, Sets)
    // but are pure functions that return new values — not external mutation
    {
        files: [
            'src/library.ts',
            'src/chest-space.ts',
            'src/identical-trades.ts',
            'src/routing/**/*.ts',
            'src/valuation/**/*.ts',
            'src/search/**/*.ts',
            'src/data-loader/**/*.ts',
            'tools/chatlog/**/*.ts',
            'src/interpolation/**/*.ts',
            'src/polling/**/*.ts',
            'src/history/**/*.ts',
            'src/tile-coords.ts',
            'src/trade-key.ts',
            'src/bulk/bulk-item.ts',
            'src/bulk/bulk-lots.ts',
            'src/bulk/bulk-piles.ts',
            'src/bulk/bulk-plan.ts',
            'src/bulk/bulk-rates.ts',
            'src/bulk/bulk-sell.ts',
            'src/bulk/bulk-sell-summary.ts',
            'src/bulk/bulk-summary.ts',
            'src/bulk/bulk-variants.ts',
            'src/bulk/cheaper-cart.ts',
            'src/map-art/map-art-grouping.ts',
            'src/map-art/map-art-index.ts',
            'src/map-art/map-art-sales.ts',
            'src/map-art/map-art-seriation.ts',
            'src/map-art/map-art-signature.ts',
            'src/map-art/map-art-similarity.ts',
            'src/map-art/map-art-sort.ts',
            'src/map-art/map-art-stacks.ts',
            'src/map-art/map-art-twins.ts',
            'src/map-art/map-art-zoom.ts',
            'src/contracts/map-colors.ts',
            'src/collectables/collectable-items.ts',
            'src/collectables/collectables-page-state.ts',
            'src/collectables/jar-entry.ts',
            'src/collectables/minecraft-text.ts',
            'src/collectables/texture-index.ts'
        ],
        rules: {
            'functional/immutable-data': 'off',
            'functional/no-let': 'off',
            'functional/prefer-tacit': 'off',
            'max-params': 'off',
            '@typescript-eslint/no-unnecessary-type-parameters': 'off',
            '@typescript-eslint/no-unsafe-type-assertion': 'off'
        }
    },
    // Route optimizer uses non-null assertions for array-index access in tight loops
    // where bounds are guaranteed by algorithm invariants (ADR-004: nearest-neighbor + 2-opt)
    {
        files: ['src/routing/route-optimizer.ts'],
        rules: {
            '@typescript-eslint/no-non-null-assertion': 'error'
        }
    },
    // Test globals declaration file — E2E test interaction requires mutable types
    {
        files: ['src/test-globals.d.ts'],
        rules: {
            'functional/prefer-immutable-types': 'off'
        }
    },
    // Chatlog run-parser: CLI script that handles unknown JSON — safety overrides needed
    {
        files: ['tools/chatlog/run-parser.ts'],
        rules: {
            '@typescript-eslint/no-explicit-any': 'off',
            '@typescript-eslint/no-unsafe-argument': 'off',
            '@typescript-eslint/no-unsafe-type-assertion': 'off',
            '@typescript-eslint/consistent-generic-constructors': 'off'
        }
    },
    // Relaxed rules for spec tests - these are large legacy test files
    {
        files: ['tests/**/*.spec.ts'],
        rules: {
            // Type assertions are standard practice for partial test mocks
            '@typescript-eslint/no-unsafe-type-assertion': 'off',
            // Duplicate strings are common in test selectors
            'sonarjs/no-duplicate-string': 'off',
            // Nested callbacks are common in test assertions
            'max-nested-callbacks': ['error', { max: 5 }],
            // Allow unsafe any in tests
            '@typescript-eslint/no-unsafe-assignment': 'off',
            '@typescript-eslint/no-unsafe-member-access': 'off',
            // Immutability: tests mutate mock data by design
            'functional/immutable-data': 'off',
            'functional/no-let': 'off',
            'functional/prefer-immutable-types': 'off',
            // JSDoc not required in test files
            'jsdoc/require-jsdoc': 'off',
            // Non-null assertions are safe in controlled test data
            '@typescript-eslint/no-non-null-assertion': 'off',
            // Prefer-readonly too strict in test setup
            '@typescript-eslint/prefer-readonly': 'off',
            // no-restricted-syntax: allow delete/Object.assign in test helpers
            'no-restricted-syntax': 'off',
            // nullish coalescing sometimes conflicts with test idioms
            '@typescript-eslint/prefer-nullish-coalescing': 'off',
            // Complexity / control flow acceptable in large spec helpers
            'sonarjs/nested-control-flow': 'off',
            'sonarjs/shorthand-property-grouping': 'off',
            'sonarjs/no-inconsistent-returns': 'off',
            // Fire-and-forget patterns are common in Playwright spec helpers
            '@typescript-eslint/no-floating-promises': 'off'
        }
    },
    // Relaxed rules for unit tests
    {
        files: ['src/**/*.test.ts', 'tools/**/*.test.ts', 'scripts/**/*.test.ts', 'workers/**/*.test.ts'],
        rules: {
            // Type assertions are standard practice for partial test mocks
            '@typescript-eslint/no-unsafe-type-assertion': 'off',
            // Duplicate strings are common in test cases
            'sonarjs/no-duplicate-string': 'off',
            // Nested callbacks are common with describe/test/expect
            'max-nested-callbacks': ['error', { max: 6 }],
            // localStorage mock returns null per API spec
            'unicorn/no-null': 'off',
            // Direct callback references are fine in tests
            'unicorn/no-array-callback-reference': 'off',
            // Array element overwrite is intentional in test data setup
            'sonarjs/no-element-overwrite': 'off',
            // Immutability: tests mutate mock data by design
            'functional/immutable-data': 'off',
            'functional/no-let': 'off',
            'functional/prefer-immutable-types': 'off',
            // JSDoc not required in test files
            'jsdoc/require-jsdoc': 'off',
            // Non-null safe in unit tests
            '@typescript-eslint/no-non-null-assertion': 'off',
            // no-restricted-syntax too strict in tests
            'no-restricted-syntax': 'off',
            '@typescript-eslint/prefer-nullish-coalescing': 'off',
            // Test cleanup patterns use delete and empty callbacks
            '@typescript-eslint/no-dynamic-delete': 'off',
            '@typescript-eslint/no-empty-function': 'off',
            '@typescript-eslint/no-unnecessary-type-parameters': 'off'
        }
    },
    // Relaxed rules for property-based tests
    {
        files: ['src/**/*.property.test.ts'],
        rules: {
            // Type assertions are standard practice for test data generation
            '@typescript-eslint/no-unsafe-type-assertion': 'off',
            // Property tests generate arbitrary data with fast-check
            '@typescript-eslint/no-unsafe-argument': 'off',
            '@typescript-eslint/no-unsafe-assignment': 'off',
            '@typescript-eslint/no-unsafe-member-access': 'off',
            // Fast-check record types are complex
            'max-params': 'off',
            // Property tests often have many nested callbacks
            'max-nested-callbacks': 'off',
            // Non-null assertions are safe when we control test data
            '@typescript-eslint/no-non-null-assertion': 'off',
            // Immutability off for test data setup
            'functional/immutable-data': 'off',
            'functional/no-let': 'off',
            'functional/prefer-immutable-types': 'off',
            // JSDoc not required in test files
            'jsdoc/require-jsdoc': 'off',
            'no-restricted-syntax': 'off',
            '@typescript-eslint/prefer-nullish-coalescing': 'off',
            // fast-check uses fc.* wildcard namespace (idiomatic)
            'local/no-wildcard-import': 'off',
            // Intentionally swapped arguments for symmetry tests
            'sonarjs/arguments-order': 'off'
        }
    },
    // Relaxed rules for BDD step definitions and support files
    {
        files: ['features/**/*.ts'],
        rules: {
            // Step definitions often have many parameters from Cucumber
            'max-params': 'off',
            // Duplicate strings are common in step definitions
            'sonarjs/no-duplicate-string': 'off',
            // Allow unsafe any in test code
            '@typescript-eslint/no-unsafe-assignment': 'off',
            '@typescript-eslint/no-unsafe-member-access': 'off',
            '@typescript-eslint/no-unsafe-call': 'off',
            '@typescript-eslint/no-unsafe-return': 'off',
            '@typescript-eslint/no-unsafe-argument': 'off',
            // Async step definitions may not need await
            '@typescript-eslint/require-await': 'off',
            // Non-null assertions are common in test assertions
            '@typescript-eslint/no-non-null-assertion': 'off',
            // Allow unused variables in destructuring (page, tileRequests)
            'unused-imports/no-unused-vars': 'off',
            // Complexity rules are too strict for test helpers
            'complexity': 'off',
            'sonarjs/cognitive-complexity': 'off',
            // Allow prefer-const violations (common in test code)
            'prefer-const': 'off',
            // Allow null in tests (some APIs return null)
            'unicorn/no-null': 'off',
            // Allow any patterns in test code
            'sonarjs/no-unused-vars': 'off',
            'sonarjs/no-dead-store': 'off',
            'sonarjs/pseudo-random': 'off',
            'sonarjs/prefer-regexp-exec': 'off',
            'sonarjs/no-os-command-from-path': 'off',
            '@typescript-eslint/no-unnecessary-condition': 'off',
            // Immutability: BDD steps mutate page state by design
            'functional/immutable-data': 'off',
            'functional/no-let': 'off',
            'functional/prefer-immutable-types': 'off',
            'functional/prefer-tacit': 'off',
            'functional/prefer-property-signatures': 'off',
            // JSDoc not required in step definitions
            'jsdoc/require-jsdoc': 'off',
            // JSDoc return/param descriptions overly strict for test helpers
            'jsdoc/require-returns': 'off',
            'jsdoc/require-param-description': 'off',
            // no-restricted-syntax too strict in test helpers
            'no-restricted-syntax': 'off',
            '@typescript-eslint/prefer-nullish-coalescing': 'off',
            '@typescript-eslint/prefer-readonly': 'off',
            '@typescript-eslint/consistent-type-imports': 'off',
            // Test files use intentional type assertions for page casting patterns
            '@typescript-eslint/no-unsafe-type-assertion': 'off',
            // Loop structure in mock generators is fine in test code
            'sonarjs/nested-control-flow': 'off',
            'sonarjs/too-many-break-or-continue-in-loop': 'off',
            'sonarjs/shorthand-property-grouping': 'off',
            // evaluate() callbacks intentionally return in some paths only
            'sonarjs/no-inconsistent-returns': 'off',
            // Test URL regex patterns don't need named capture groups
            'regexp/prefer-named-capture-group': 'off',
            'regexp/no-unused-capturing-group': 'off'
        }
    },
    // Relaxed rules for test helper / fixture files
    {
        files: ['tests/helpers/**/*.ts'],
        rules: {
            // Type assertions are standard in test mocks
            '@typescript-eslint/no-unsafe-type-assertion': 'off',
            '@typescript-eslint/no-unsafe-assignment': 'off',
            '@typescript-eslint/no-unsafe-member-access': 'off',
            // Immutability: test helpers mutate mock data by design
            'functional/immutable-data': 'off',
            'functional/no-let': 'off',
            'functional/prefer-immutable-types': 'off',
            // JSDoc param/return descriptions overly strict for test helpers
            'jsdoc/require-jsdoc': 'off',
            'jsdoc/require-returns': 'off',
            'jsdoc/require-param-description': 'off',
            // Complexity acceptable in mock/fixture generators
            'sonarjs/nested-control-flow': 'off',
            'sonarjs/too-many-break-or-continue-in-loop': 'off',
            'sonarjs/shorthand-property-grouping': 'off',
            'sonarjs/no-duplicate-string': 'off',
            'no-restricted-syntax': 'off',
            '@typescript-eslint/prefer-nullish-coalescing': 'off',
            '@typescript-eslint/no-non-null-assertion': 'off'
        }
    },
    // Relaxed rules for CLI build scripts
    {
        files: ['scripts/**/*.ts'],
        rules: {
            // CLI scripts commonly use process.exit
            'unicorn/no-process-exit': 'off',
            // top-level await not always appropriate for CLI entry points
            'unicorn/prefer-top-level-await': 'off',
            // CLI scripts can have higher complexity
            'complexity': ['error', { max: 25 }],
            'sonarjs/cognitive-complexity': 'off',
            // Allow more params for utility functions
            'max-params': ['error', { max: 10 }],
            // Allow forEach in scripts (simpler for logging)
            'unicorn/no-for-each': 'off',
            // Allow null for external API compat
            'unicorn/no-null': 'off',
            // Allow abbreviations common in scripts including "utils" in filenames
            'unicorn/name-replacements': ['error', {
                replacements: {
                    dir: false,
                    msg: false,
                    err: false,
                    i: false,
                    utils: false
                }
            }],
            // Allow unsafe any in build scripts
            '@typescript-eslint/no-unsafe-assignment': 'off',
            '@typescript-eslint/no-unsafe-member-access': 'off',
            '@typescript-eslint/no-unsafe-argument': 'off',
            // Duplicate strings in logging are fine
            'sonarjs/no-duplicate-string': 'off',
            // Allow callback reference in simple cases
            'unicorn/no-array-callback-reference': 'off',
            // Scripts mutate data structures for side-effectful CLI work
            'functional/immutable-data': 'off',
            'functional/no-let': 'off',
            'functional/prefer-immutable-types': 'off',
            'functional/prefer-tacit': 'off',
            'functional/prefer-property-signatures': 'off',
            // No JSDoc required in CLI scripts
            'jsdoc/require-jsdoc': 'off',
            // Object.assign and delete patterns allowed in scripts
            'no-restricted-syntax': 'off',
            '@typescript-eslint/prefer-nullish-coalescing': 'off',
            '@typescript-eslint/prefer-readonly': 'off'
        }
    },
    // Cloudflare Workers: module-level cache state and the platform's `Env`/`env` naming
    {
        files: ['workers/**/*.ts'],
        rules: {
            'functional/no-let': 'off',
            'functional/prefer-immutable-types': 'off',
            'functional/prefer-tacit': 'off',
            'unicorn/name-replacements': ['error', { replacements: { env: false, Env: false } }]
        }
    },
    // Service worker (ADR-026): event handlers and the stored shop data keep local state
    {
        files: ['src/pwa/**/*.ts'],
        ignores: ['src/pwa/**/*.test.ts'],
        rules: {
            'functional/no-let': 'off',
            'functional/immutable-data': 'off',
            'functional/prefer-immutable-types': 'off',
            '@typescript-eslint/no-unsafe-type-assertion': 'off'
        }
    },
    // Last: switch off the ESLint rules that oxlint (.oxlintrc.json) already enforces, per file override,
    // including the type-aware typescript-eslint rules (oxlint's `options.typeAware`, run by tsgolint).
    // The typed rules above stay configured for when oxlint or tsgolint cannot run; the type information
    // is still needed by the functional and sonarjs rules.
    ...(oxlintRuns ? await oxlint.buildFromConfigFile('./.oxlintrc.json', { typeAware: oxlintTypeAware }) : [])
);
