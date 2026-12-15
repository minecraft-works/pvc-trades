/**
 * The mod-contract workflow's file work (ADR-056), see scripts/contracts/contract-copies.ts.
 *
 *   tsx scripts/copy-contract.ts copy --into <game mod checkout> --sha <web commit> --message <file>
 *     Makes the game mod's copies equal to docs/ and sets its contract.ref; writes the commit
 *     message, and `changed=true|false` to $GITHUB_OUTPUT.
 *   tsx scripts/copy-contract.ts body --diff <name-status file> --sha <web commit> --out <file>
 *     Writes the pull request's description.
 */
import { appendFileSync, globSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { parseArgs } from 'node:util';

import { commitMessage, type ContractFile, type CopiedFolders, isCopied, parseCopiedFolders, planContractCopy, pullRequestBody, type WebCommit } from './contracts/contract-copies.js';

const WEB_DOCS = 'docs';
const RESOURCES = 'src/test/resources';

function readJsonFiles(root: string, copied: CopiedFolders): ContractFile[] {
    return globSync('**/*.json', { cwd: root })
        .map(file => file.replaceAll('\\', '/'))
        .filter(file => isCopied(file, copied))
        .map(file => ({ path: file, text: readFileSync(path.join(root, file), 'utf8') }));
}

function readCopiedFolders(checkout: string): CopiedFolders {
    const [driftTest] = globSync('src/test/java/**/ContractDriftTest.java', { cwd: checkout });
    const copied = driftTest === undefined ? undefined : parseCopiedFolders(readFileSync(path.join(checkout, driftTest), 'utf8'));
    if (copied === undefined) {
        throw new Error(`No ContractDriftTest.FOLDERS in ${checkout}: the game mod no longer lists its contract folders there`);
    }
    return copied;
}

function setOutput(name: string, value: string): void {
    const file = process.env['GITHUB_OUTPUT'];
    if (file !== undefined && file !== '') {
        appendFileSync(file, `${name}=${value}\n`);
    }
}

function copy(checkout: string, commit: WebCommit, messageFile: string): void {
    const copied = readCopiedFolders(checkout);
    const resources = path.join(checkout, RESOURCES);
    const changes = planContractCopy(readJsonFiles(WEB_DOCS, copied), readJsonFiles(resources, copied), copied);
    for (const change of changes) {
        const target = path.join(resources, change.path);
        if (change.text === undefined) {
            rmSync(target);
        } else {
            mkdirSync(path.dirname(target), { recursive: true });
            writeFileSync(target, change.text);
        }
        console.log(`${change.kind} ${change.path}`);
    }
    if (changes.length > 0) {
        writeFileSync(path.join(checkout, 'contract.ref'), `${commit.sha}\n`);
        writeFileSync(messageFile, commitMessage(changes, commit));
    } else {
        console.log(`The game mod's copies of ${copied.folders.join(', ')} equal the web's`);
    }
    setOutput('changed', String(changes.length > 0));
}

const { positionals, values } = parseArgs({
    allowPositionals: true,
    options: {
        into: { type: 'string' },
        sha: { type: 'string' },
        message: { type: 'string' },
        diff: { type: 'string' },
        out: { type: 'string' },
        repository: { type: 'string', default: process.env['GITHUB_REPOSITORY'] ?? 'minecraft-works/pvc-trades' }
    }
});
const [command] = positionals;
const { into, sha, message, diff, out, repository } = values;
if (sha === undefined || sha === '') {
    throw new Error('--sha <web commit> is required');
}
const commit = { repository, sha };
if (command === 'copy' && into !== undefined && message !== undefined) {
    copy(into, commit, message);
} else if (command === 'body' && diff !== undefined && out !== undefined) {
    writeFileSync(out, pullRequestBody(readFileSync(diff, 'utf8'), commit));
} else {
    throw new Error('Usage: copy-contract.ts copy --into <dir> --sha <sha> --message <file> | body --diff <file> --sha <sha> --out <file>');
}
