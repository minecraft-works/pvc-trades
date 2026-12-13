/**
 * The history Worker's bindings.
 *
 * @module workers/history/env
 */

import type { D1Database } from './d1.js';

/** Bindings and variables of the history Worker (wrangler.toml) */
export interface Env {
    DB: D1Database;
    /** Comma-separated origins allowed to read the API from a browser */
    ALLOWED_ORIGINS: string;
    /** `owner/name` of the repository with the snapshot workflow (keep-alive.ts) */
    GITHUB_REPOSITORY?: string;
    /** Secret: fine-grained token with "Actions: read and write" on that repository; unset turns the snapshot trigger off */
    GITHUB_DISPATCH_TOKEN?: string;
}
