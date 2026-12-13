/**
 * Pure measuring behind `npm run lint:size` (ADR-052): the lines of a TypeScript file and of each
 * function in it, counted like ESLint's `max-lines` and `max-lines-per-function` with
 * `skipBlankLines` and `skipComments`: a line counts when it holds code, not only blanks or comments.
 */
import ts from 'typescript';

/** A function's size */
export interface FunctionSize {
    /** Its name, with the functions it sits in: `createCart > onClick`; ` #2` on a repeated name */
    readonly name: string;
    /** First line, 1-based */
    readonly line: number;
    /** Lines of code, its nested functions included */
    readonly lines: number;
}

/** A file's size and its functions' */
export interface SourceSize {
    readonly lines: number;
    readonly functions: readonly FunctionSize[];
}

const MAX_LABEL = 60;

function isJsDocumentNode(node: ts.Node): boolean {
    return node.kind >= ts.SyntaxKind.FirstJSDocNode && node.kind <= ts.SyntaxKind.LastJSDocNode;
}

// Marks the lines a token covers, so comments and blank lines stay unmarked
function markCodeLines(sourceFile: ts.SourceFile): boolean[] {
    const code = Array.from({ length: sourceFile.getLineStarts().length }, () => false);
    const visit = (node: ts.Node): void => {
        if (isJsDocumentNode(node)) { return; }
        const children = node.getChildren(sourceFile);
        if (children.length > 0) {
            for (const child of children) { visit(child); }
            return;
        }
        const start = node.getStart(sourceFile);
        if (node.end <= start) { return; }
        const first = sourceFile.getLineAndCharacterOfPosition(start).line;
        const last = sourceFile.getLineAndCharacterOfPosition(node.end - 1).line;
        for (let line = first; line <= last; line++) { code[line] = true; }
    };
    visit(sourceFile);
    return code;
}

// Whether each line counts: it holds code and is not blank (a blank line inside a template does not)
function countedLines(sourceFile: ts.SourceFile): boolean[] {
    const text = sourceFile.text;
    const starts = sourceFile.getLineStarts();
    const code = markCodeLines(sourceFile);
    return code.map((isCode, line) => isCode && text.slice(starts[line] ?? 0, starts[line + 1] ?? text.length).trim() !== '');
}

function hasBody(node: ts.Node): node is ts.FunctionLikeDeclaration & { body: ts.Node } {
    return (ts.isFunctionDeclaration(node) || ts.isFunctionExpression(node) || ts.isArrowFunction(node)
        || ts.isMethodDeclaration(node) || ts.isConstructorDeclaration(node) || ts.isGetAccessorDeclaration(node)
        || ts.isSetAccessorDeclaration(node)) && node.body !== undefined;
}

// `(function () { … })()` and `(() => { … })()`: ESLint leaves immediately invoked functions out
function isIife(node: ts.Node): boolean {
    let outer = node;
    while (ts.isParenthesizedExpression(outer.parent)) { outer = outer.parent; }
    return ts.isCallExpression(outer.parent) && outer.parent.expression === outer;
}

function label(text: string): string {
    const oneLine = text.replaceAll(/\s+/g, ' ');
    return oneLine.length > MAX_LABEL ? `${oneLine.slice(0, MAX_LABEL)}…` : oneLine;
}

// `describe('cart')` for a callback passed to a call, `items.map()` without a string argument
function callbackName(call: ts.CallExpression | ts.NewExpression, sourceFile: ts.SourceFile): string {
    const [first] = call.arguments ?? [];
    const argument = first !== undefined && ts.isStringLiteralLike(first) ? `'${label(first.text)}'` : '';
    return `${label(call.expression.getText(sourceFile))}(${argument})`;
}

// The name a function expression takes from where it sits; it can only be the initializer or right side
function nameFromParent(node: ts.Node, sourceFile: ts.SourceFile): string {
    const parent = node.parent;
    if (ts.isVariableDeclaration(parent) || ts.isPropertyAssignment(parent) || ts.isPropertyDeclaration(parent)) {
        return label(parent.name.getText(sourceFile));
    }
    if (ts.isBinaryExpression(parent)) { return label(parent.left.getText(sourceFile)); }
    if ((ts.isCallExpression(parent) || ts.isNewExpression(parent)) && node.pos >= parent.expression.end) {
        return callbackName(parent, sourceFile);
    }
    if (ts.isExportAssignment(parent)) { return 'default'; }
    return '<anonymous>';
}

// The function's own name; a class member's is `Class.member`
function ownName(node: ts.FunctionLikeDeclaration, sourceFile: ts.SourceFile): string {
    const member = ts.isConstructorDeclaration(node) ? 'constructor' : node.name?.getText(sourceFile);
    if (member === undefined) { return nameFromParent(node, sourceFile); }
    const owner = node.parent;
    const isClassMember = (ts.isClassDeclaration(owner) || ts.isClassExpression(owner)) && !ts.isFunctionDeclaration(node);
    return isClassMember ? `${owner.name?.text ?? '<class>'}.${label(member)}` : label(member);
}

/**
 * Measures a TypeScript file.
 * @param fileName - Its path, for the parser
 * @param text - Its source
 * @returns Its lines of code and every function with a body (immediately invoked ones left out)
 */
export function measureSource(fileName: string, text: string): SourceSize {
    const sourceFile = ts.createSourceFile(fileName, text, ts.ScriptTarget.Latest, true, ts.ScriptKind.TS);
    const counted = countedLines(sourceFile);
    const lineOf = (position: number): number => sourceFile.getLineAndCharacterOfPosition(position).line;
    const functions: FunctionSize[] = [];
    const seen = new Map<string, number>();
    const visit = (node: ts.Node, path: readonly string[]): void => {
        let inner = path;
        if (hasBody(node) && !isIife(node)) {
            inner = [...path, ownName(node, sourceFile)];
            const first = lineOf(node.getStart(sourceFile));
            const last = lineOf(node.end - 1);
            const lines = counted.slice(first, last + 1).filter(Boolean).length;
            const base = inner.join(' > ');
            const occurrence = (seen.get(base) ?? 0) + 1;
            seen.set(base, occurrence);
            functions.push({ name: occurrence === 1 ? base : `${base} #${String(occurrence)}`, line: first + 1, lines });
        }
        ts.forEachChild(node, (child) => { visit(child, inner); });
    };
    visit(sourceFile, []);
    return { lines: counted.filter(Boolean).length, functions };
}
