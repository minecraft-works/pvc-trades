/**
 * The test-presence ratchet (ADR-053): every source file that unit tests
 * answer for (scripts/test-convention.ts) has a `*.test.ts` next to it, or is
 * in the committed baseline of files that had none when the check began. The
 * baseline only shrinks: an entry that no longer needs to be there fails too.
 *
 * @module scripts/test-presence
 */

import ts from 'typescript';

import { byPath, needsUnitTest, testFileFor } from './test-convention.js';

/** What the check found */
export interface TestPresenceReport {
    /** Files that need a test and have none, and are not in the baseline */
    readonly missing: readonly string[];
    /** Baseline entries to delete: the file has a test now, is gone, or needs none */
    readonly stale: readonly string[];
}

/** What the check reads */
export interface TestPresenceInput {
    /** Every source file, as paths from the repository root with forward slashes */
    readonly files: readonly string[];
    /** The committed baseline */
    readonly baseline: readonly string[];
    /** Whether a file declares only types (it has no code to test) */
    readonly isTypeOnly: (file: string) => boolean;
}

/**
 * Whether a statement leaves nothing at run time
 * @param statement - A top-level statement
 * @returns True for interfaces, type aliases, `declare` and type-only imports and exports
 */
function isTypeOnlyStatement(statement: ts.Statement): boolean {
    if (ts.isInterfaceDeclaration(statement) || ts.isTypeAliasDeclaration(statement)) {
        return true;
    }
    if (ts.isImportDeclaration(statement)) {
        return statement.importClause?.phaseModifier === ts.SyntaxKind.TypeKeyword;
    }
    if (ts.isExportDeclaration(statement)) {
        return statement.isTypeOnly;
    }
    return ts.canHaveModifiers(statement)
        && (ts.getModifiers(statement) ?? []).some(modifier => modifier.kind === ts.SyntaxKind.DeclareKeyword);
}

/**
 * Whether a module declares only types, so a unit test has nothing to run
 * @param source - The module's text
 * @returns True when every top-level statement is type-only
 */
export function isTypeOnlyModule(source: string): boolean {
    const file = ts.createSourceFile('module.ts', source, ts.ScriptTarget.Latest, false, ts.ScriptKind.TS);
    return file.statements.every(statement => isTypeOnlyStatement(statement));
}

/**
 * The files that need a test and have none
 * @param files - Every source file
 * @param isTypeOnly - Whether a file declares only types
 * @returns Paths, sorted
 */
export function findUntested(files: readonly string[], isTypeOnly: (file: string) => boolean): string[] {
    const present = new Set(files);
    return files.filter(file => needsUnitTest(file) && !present.has(testFileFor(file)) && !isTypeOnly(file)).toSorted(byPath);
}

/**
 * Compare the untested files with the baseline
 * @param input - The source files, the baseline and the type-only test
 * @returns New untested files, and baseline entries to delete
 */
export function checkTestPresence(input: TestPresenceInput): TestPresenceReport {
    const untested = findUntested(input.files, input.isTypeOnly);
    const untestedSet = new Set(untested);
    const baseline = new Set(input.baseline);
    return {
        missing: untested.filter(file => !baseline.has(file)),
        stale: [...baseline].filter(file => !untestedSet.has(file)).toSorted(byPath),
    };
}
