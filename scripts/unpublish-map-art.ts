/**
 * Roll back a trusted account's map art (ADR-049 section 16): shows how many
 * rows of each table the account last reported, and with `--apply` takes them
 * off the website in one batch. Remove the account from the sync Worker's
 * `TRUSTED_SHOP_REPORTERS` first, or its next report publishes again.
 *
 * Usage: `CLOUDFLARE_ACCOUNT_ID=… HISTORY_DATABASE_ID=… HISTORY_D1_TOKEN=… npx tsx scripts/unpublish-map-art.ts <account id> [--apply]`
 * (the snapshot job's token, "D1: Edit"). D1 Time Travel restores the database
 * to any minute of the last 7 days if a rollback was a mistake.
 */
import { parseArgs } from 'node:util';

import { createD1Client } from './history/d1-client';
import { countAccountRows, unpublishMapArt } from './history/unpublish-map-art';

const { values, positionals } = parseArgs({ allowPositionals: true, options: { apply: { type: 'boolean', default: false } } });
const account = positionals[0] ?? '';
if (!/^[\w-]{22}$/u.test(account)) {
    console.error('Give the account id: the 22 characters of a token before the dot.');
    process.exit(1);
}

const { CLOUDFLARE_ACCOUNT_ID: accountId, HISTORY_DATABASE_ID: databaseId, HISTORY_D1_TOKEN: token } = process.env;
if (!accountId || !databaseId || !token) {
    console.error('Set CLOUDFLARE_ACCOUNT_ID, HISTORY_DATABASE_ID and HISTORY_D1_TOKEN (permission: D1: Edit).');
    process.exit(1);
}

const client = createD1Client({ accountId, databaseId, token });
console.table(await countAccountRows(client, account));
if (values.apply) {
    await unpublishMapArt(client, account);
    console.log('Unpublished. The history Worker serves the change within its cache time (15 minutes for the index).');
} else {
    console.log('Nothing changed: run again with --apply to unpublish these rows.');
}
