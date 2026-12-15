import { describe, expect, it } from 'vitest';

import { asCopyText, commitMessage, isCopied, parseCopiedFolders, planContractCopy, pullRequestBody } from './contract-copies.js';

const DRIFT_TEST = `
class ContractDriftTest {
    /** Folders of {@code docs} copied to the test resources with the same layout. */
    static final List<String> FOLDERS = List.of("sync-protocol/examples", "shop-deals",
            "map-art", "contracts");

    /** Web examples the mod deliberately has no copy of. */
    static final Set<String> NOT_COPIED = Set.of("map-art/skipped.json");
}`;

const copied = { folders: ['sync-protocol/examples', 'contracts'], notCopied: ['contracts/skipped.json'] };
const commit = { repository: 'minecraft-works/pvc-trades', sha: '0123456789abcdef0123456789abcdef01234567' };

describe('parseCopiedFolders', () => {
    it('reads FOLDERS and NOT_COPIED from the mod drift test, across lines', () => {
        expect(parseCopiedFolders(DRIFT_TEST)).toStrictEqual({
            folders: ['sync-protocol/examples', 'shop-deals', 'map-art', 'contracts'],
            notCopied: ['map-art/skipped.json']
        });
    });

    it('takes an empty NOT_COPIED', () => {
        const source = 'static final List<String> FOLDERS = List.of("contracts");\nstatic final Set<String> NOT_COPIED = Set.of();';
        expect(parseCopiedFolders(source)).toStrictEqual({ folders: ['contracts'], notCopied: [] });
    });

    it('finds nothing when the test no longer lists its folders', () => {
        expect(parseCopiedFolders('class ContractDriftTest {}')).toBeUndefined();
        expect(parseCopiedFolders('static final List<String> FOLDERS = List.of();')).toBeUndefined();
    });
});

describe('isCopied', () => {
    it('takes JSON files at any depth of the folders, but not the skipped ones', () => {
        expect(isCopied('sync-protocol/examples/client-hello.json', copied)).toBe(true);
        expect(isCopied('contracts/nested/x.schema.json', copied)).toBe(true);
        expect(isCopied('contracts/skipped.json', copied)).toBe(false);
        expect(isCopied('contracts/README.md', copied)).toBe(false);
        expect(isCopied('sync-protocol.md', copied)).toBe(false);
        expect(isCopied('contracts-old/x.json', copied)).toBe(false);
    });
});

describe('planContractCopy', () => {
    it('adds, changes and removes copies until they equal the web files', () => {
        const web = [
            { path: 'contracts/new.json', text: '{"new":1}' },
            { path: 'contracts/same.json', text: '{}' },
            { path: 'sync-protocol/examples/changed.json', text: '{"v":2}' },
            { path: 'contracts/skipped.json', text: '{}' },
            { path: 'map-art/example-index.json', text: '{}' }
        ];
        const copies = [
            { path: 'contracts/same.json', text: '{}' },
            { path: 'sync-protocol/examples/changed.json', text: '{"v":1}' },
            { path: 'contracts/gone.json', text: '{}' },
            { path: 'other/kept.json', text: '{}' }
        ];
        expect(planContractCopy(web, copies, copied)).toStrictEqual([
            { path: 'contracts/gone.json', kind: 'removed' },
            { path: 'contracts/new.json', kind: 'added', text: '{"new":1}\n' },
            { path: 'sync-protocol/examples/changed.json', kind: 'changed', text: '{"v":2}\n' }
        ]);
    });

    it('changes nothing when the copies equal the web files as the mod formats them', () => {
        const web = [{ path: 'contracts/a.json', text: '{\r\n  "a": 1 \r\n}' }];
        expect(planContractCopy(web, [{ path: 'contracts/a.json', text: '{\n  "a": 1\n}\n' }], copied)).toStrictEqual([]);
    });
});

describe('asCopyText', () => {
    it('writes LF line endings, no trailing whitespace and one final newline', () => {
        expect(asCopyText('{\r\n  "a": 1\t\r\n}')).toBe('{\n  "a": 1\n}\n');
        expect(asCopyText('{}\n\n\n')).toBe('{}\n');
        expect(asCopyText('{"text": "a  b"}\n')).toBe('{"text": "a  b"}\n');
    });
});

describe('commitMessage', () => {
    it('names the web commit and lists the changes', () => {
        expect(commitMessage([{ path: 'contracts/a.json', kind: 'changed', text: '{}' }], commit)).toBe([
            'chore(contract): copy the web contract at 0123456',
            '',
            `From minecraft-works/pvc-trades@${commit.sha} (contract.ref).`,
            '',
            '- changed contracts/a.json',
            ''
        ].join('\n'));
    });
});

describe('pullRequestBody', () => {
    it('lists every copy the branch changes, without the resources folder', () => {
        const diff = 'M\tcontract.ref\nA\tsrc/test/resources/contracts/new.json\nD\tsrc/test/resources/map-art/old.json\n'
            + 'R100\tsrc/test/resources/contracts/a.json\tsrc/test/resources/contracts/b.json\n';
        const body = pullRequestBody(diff, commit);
        expect(body).toContain(`minecraft-works/pvc-trades@${commit.sha}`);
        expect(body).toContain('- changed `contract.ref`\n- added `contracts/new.json`\n- removed `map-art/old.json`\n'
            + '- renamed `contracts/a.json` → `contracts/b.json`\n');
        expect(body).toContain('may need porting');
    });

    it('says when the branch changes no copies', () => {
        expect(pullRequestBody('\n', commit)).toContain('### Changed copies\n\n- none\n');
    });
});
