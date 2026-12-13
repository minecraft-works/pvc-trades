/**
 * Write the generated contract files to docs/contracts (ADR-051): the JSON
 * Schemas of the contracts, constants.json, and the route vectors' orders
 * computed again by the website's code. Run after changing src/contracts,
 * the route optimiser, cart-order.ts or static-route.ts, and commit the
 * result: the game mod reads these files.
 *
 * Usage: npm run contracts:generate
 */

import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';

import { contractFiles } from './contracts/contract-files.js';

const ROOT = path.resolve(import.meta.dirname, '..');

const files = contractFiles(file => readFileSync(path.resolve(ROOT, file), 'utf8'));
for (const [file, text] of files) {
    const target = path.resolve(ROOT, file);
    mkdirSync(path.dirname(target), { recursive: true });
    writeFileSync(target, text);
}
console.log(`Wrote ${String(files.size)} contract files to docs/contracts`);
