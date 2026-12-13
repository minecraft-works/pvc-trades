/**
 * Every generated contract file in docs/contracts (ADR-051): the JSON
 * Schemas, constants.json and the route vectors. `npm run contracts:generate`
 * writes them; a unit test compares them with the committed ones.
 *
 * @module scripts/contracts/contract-files
 */

import { CONSTANTS_PATH, contractConstantsText } from './contract-constants.js';
import { contractSchemaFiles } from './contract-schemas.js';
import { routeVectorFiles } from './route-vectors.js';

/** The folder of the generated files, from the repository root */
export const CONTRACTS_DIR = 'docs/contracts';

/**
 * The generated contract files
 * @param read - Reads a file of the repository, by path from its root (the route vectors' inputs)
 * @returns Their text by path from the repository root
 */
export function contractFiles(read: (path: string) => string): ReadonlyMap<string, string> {
    return new Map([
        ...contractSchemaFiles(),
        [CONSTANTS_PATH, contractConstantsText()],
        ...routeVectorFiles(read),
    ]);
}
