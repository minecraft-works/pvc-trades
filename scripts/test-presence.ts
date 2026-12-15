/**
 * The test-presence ratchet (ADR-053): every source file that unit tests
 * answer for (scripts/test-convention.ts) has a `*.test.ts` next to it, or is
 * in the committed baseline of files that had none when the check began. The
 * baseline only shrinks: an entry that no longer needs to be there fails too.
 * A module that only declares types and constant data (a constants module,
 * an interface) has nothing a unit test could run, so it needs none.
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
    /** Whether a file declares only types and constant data (it has no code to test) */
    readonly isDeclarationOnly: (file: string) => boolean;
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
 * Whether an expression is constant data: literals, and objects, arrays,
 * arithmetic and type assertions made of them. A call, a function, a class or
 * a name of something else is code.
 * @param expression - An initializer
 * @returns True when evaluating it runs nothing of the module's own
 */
function isLiteralData(expression: ts.Expression): boolean {
    let node = expression;
    while (ts.isParenthesizedExpression(node) || ts.isAsExpression(node) || ts.isSatisfiesExpression(node)
        || ts.isPrefixUnaryExpression(node)) {
        node = ts.isPrefixUnaryExpression(node) ? node.operand : node.expression;
    }
    if (ts.isStringLiteral(node) || ts.isNumericLiteral(node) || ts.isBigIntLiteral(node)
        || ts.isNoSubstitutionTemplateLiteral(node)) {
        return true;
    }
    if (node.kind === ts.SyntaxKind.TrueKeyword || node.kind === ts.SyntaxKind.FalseKeyword) {
        return true;
    }
    if (ts.isBinaryExpression(node)) {
        return isLiteralData(node.left) && isLiteralData(node.right);
    }
    if (ts.isArrayLiteralExpression(node)) {
        return node.elements.every(element => isLiteralData(element));
    }
    if (ts.isObjectLiteralExpression(node)) {
        return node.properties.every(property => ts.isPropertyAssignment(property) && isLiteralData(property.initializer));
    }
    return false;
}

/**
 * Whether a statement is a `const` holding constant data
 * @param statement - A top-level statement
 * @returns True for `[export] const NAME = <literal data>`
 */
function isConstantStatement(statement: ts.Statement): boolean {
    if (!ts.isVariableStatement(statement) || (statement.declarationList.flags & ts.NodeFlags.Const) === 0) {
        return false;
    }
    return statement.declarationList.declarations.every(declaration =>
        ts.isIdentifier(declaration.name) && declaration.initializer !== undefined && isLiteralData(declaration.initializer));
}

/**
 * Whether a module only declares types and constant data, so a unit test has nothing to run
 * @param source - The module's text
 * @returns True when every top-level statement is type-only or a constant
 */
export function isDeclarationOnlyModule(source: string): boolean {
    const file = ts.createSourceFile('module.ts', source, ts.ScriptTarget.Latest, false, ts.ScriptKind.TS);
    return file.statements.every(statement => isTypeOnlyStatement(statement) || isConstantStatement(statement));
}

/**
 * The files that need a test and have none
 * @param files - Every source file
 * @param isDeclarationOnly - Whether a file declares only types and constant data
 * @returns Paths, sorted
 */
export function findUntested(files: readonly string[], isDeclarationOnly: (file: string) => boolean): string[] {
    const present = new Set(files);
    return files.filter(file => needsUnitTest(file) && !present.has(testFileFor(file)) && !isDeclarationOnly(file))
        .toSorted(byPath);
}

/**
 * Compare the untested files with the baseline
 * @param input - The source files, the baseline and the declaration-only test
 * @returns New untested files, and baseline entries to delete
 */
export function checkTestPresence(input: TestPresenceInput): TestPresenceReport {
    const untested = findUntested(input.files, input.isDeclarationOnly);
    const untestedSet = new Set(untested);
    const baseline = new Set(input.baseline);
    return {
        missing: untested.filter(file => !baseline.has(file)),
        stale: [...baseline].filter(file => !untestedSet.has(file)).toSorted(byPath),
    };
}
