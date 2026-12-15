/**
 * Copies the web contract into the game mod (ADR-056): which JSON files of `docs/` the mod keeps
 * under `src/test/resources/` with the same layout, and how a copy differs from the web's. The
 * folder list is the mod's own `ContractDriftTest.FOLDERS` (and `NOT_COPIED`), read from its
 * source, so both repositories agree on what a copy is. Pure: the mod-contract workflow's
 * script (scripts/copy-contract.ts) reads and writes the files.
 */

/** A JSON file, by its path under `docs/` (web) or `src/test/resources/` (mod), with `/` */
export interface ContractFile {
    readonly path: string;
    readonly text: string;
}

/** What the mod's drift test compares: folders of `docs/`, and web files it has no copy of */
export interface CopiedFolders {
    readonly folders: readonly string[];
    readonly notCopied: readonly string[];
}

/** One difference between the web's file and the mod's copy */
export interface ContractChange {
    readonly path: string;
    readonly kind: 'added' | 'changed' | 'removed';
    /** The web's text, for an added or changed file */
    readonly text?: string;
}

function stringLiterals(source: string, field: string, collection: 'List' | 'Set'): string[] | undefined {
    const declaration = new RegExp(String.raw`\b${field}\s*=\s*${collection}\.of\((?<items>[^)]*)\)`, 'u').exec(source);
    const items = declaration?.groups?.['items'];
    if (items === undefined) {
        return undefined;
    }
    return [...items.matchAll(/"(?<value>[^"\\]*)"/gu)].map(match => match.groups?.['value'] ?? '');
}

/**
 * The folders the mod copies, read from its `ContractDriftTest.java`.
 * @param source - The Java source of the mod's ContractDriftTest
 * @returns Its FOLDERS and NOT_COPIED, or undefined when it has no FOLDERS list
 */
export function parseCopiedFolders(source: string): CopiedFolders | undefined {
    const folders = stringLiterals(source, 'FOLDERS', 'List');
    if (folders === undefined || folders.length === 0) {
        return undefined;
    }
    return { folders, notCopied: stringLiterals(source, 'NOT_COPIED', 'Set') ?? [] };
}

/**
 * Whether the mod keeps a copy of a file: a JSON file in one of the folders (at any depth, as the
 * drift test walks them) and not one it skips.
 * @param path - Path under `docs/` or `src/test/resources/`, with `/`
 * @param copied - The mod's folders
 * @returns True for a file the copies mirror
 */
export function isCopied(path: string, copied: CopiedFolders): boolean {
    return path.endsWith('.json') && !copied.notCopied.includes(path)
        && copied.folders.some(folder => path.startsWith(`${folder}/`));
}

/**
 * A web file's text as the mod keeps it: its Spotless rule for JSON wants LF line endings, no
 * trailing whitespace and one final newline.
 * @param text - The file's text
 * @returns The text the copy holds
 */
export function asCopyText(text: string): string {
    const lines = text.replaceAll('\r\n', '\n').split('\n').map(line => line.trimEnd());
    while (lines.at(-1) === '') {
        lines.pop();
    }
    return `${lines.join('\n')}\n`;
}

/**
 * What makes the mod's copies equal to the web's files.
 * @param web - The web's files under `docs/` (others than the copied ones are left out)
 * @param copies - The mod's files under `src/test/resources/` (likewise)
 * @param copied - The mod's folders
 * @returns The changes, by path; an added or changed file's text as the mod keeps it
 */
export function planContractCopy(web: readonly ContractFile[], copies: readonly ContractFile[], copied: CopiedFolders): ContractChange[] {
    const webFiles = new Map(web.filter(file => isCopied(file.path, copied)).map(file => [file.path, asCopyText(file.text)]));
    const copyFiles = new Map(copies.filter(file => isCopied(file.path, copied)).map(file => [file.path, file.text]));
    const changes: ContractChange[] = [];
    for (const [path, text] of webFiles) {
        const copy = copyFiles.get(path);
        if (copy === undefined) {
            changes.push({ path, text, kind: 'added' });
        } else if (asCopyText(copy) !== text) {
            changes.push({ path, text, kind: 'changed' });
        }
    }
    for (const path of copyFiles.keys()) {
        if (!webFiles.has(path)) {
            changes.push({ path, kind: 'removed' });
        }
    }
    return changes.toSorted((a, b) => a.path.localeCompare(b.path, 'en'));
}

/** The web commit a copy comes from */
export interface WebCommit {
    /** `owner/name` of the web repository */
    readonly repository: string;
    readonly sha: string;
}

/**
 * The mod commit's message for one copy.
 * @param changes - This copy's changes
 * @param commit - The web commit copied
 * @returns A conventional commit message
 */
export function commitMessage(changes: readonly ContractChange[], commit: WebCommit): string {
    const lines = changes.map(change => `- ${change.kind} ${change.path}`);
    return [`chore(contract): copy the web contract at ${commit.sha.slice(0, 7)}`, '',
        `From ${commit.repository}@${commit.sha} (contract.ref).`, '', ...lines, ''].join('\n');
}

const STATUS: Readonly<Record<string, string>> = { A: 'added', M: 'changed', D: 'removed', R: 'renamed' };
const RESOURCES = 'src/test/resources/';

/**
 * The pull request's description: the web commit, every copy the branch changes, and what to do.
 * @param diff - `git diff --name-status` of the branch against the mod's base branch
 * @param commit - The web commit the branch copies now
 * @returns Markdown
 */
export function pullRequestBody(diff: string, commit: WebCommit): string {
    const files = diff.split('\n').filter(line => line.trim() !== '').map(line => {
        const [status = '', ...paths] = line.split('\t');
        const kind = STATUS[status.charAt(0)] ?? status;
        return `- ${kind} \`${paths.map(path => path.replace(RESOURCES, '')).join('` → `')}\``;
    });
    return [
        `Copies the web contract at ${commit.repository}@${commit.sha} into \`src/test/resources/\` `
            + 'and sets `contract.ref` to that commit.',
        '',
        '### Changed copies',
        '',
        ...(files.length > 0 ? files : ['- none']),
        '',
        '### Before merging',
        '',
        'The mod may need porting: this pull request only copies the contract. Its CI says what '
            + '(`ContractDriftTest`, `ContractSchemaTest`, `ContractConstantsTest`, `RouteVectorsTest`). '
            + 'Push the port to this branch; a later contract change adds its copy on top.',
        '',
        `Opened by the \`mod-contract\` workflow of ${commit.repository}; see its contract-change skill.`,
        ''
    ].join('\n');
}
