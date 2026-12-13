/**
 * The players Worker's CORS headers: any origin may read the public player list.
 *
 * @module workers/players/cors
 */

export const ALLOWED_METHODS = 'GET, HEAD, OPTIONS';

export const CORS_HEADERS = {
    'Access-Control-Allow-Origin': '*',
    'Access-Control-Allow-Methods': ALLOWED_METHODS,
    // EventSource sends it when it reconnects
    'Access-Control-Allow-Headers': 'Last-Event-ID',
    'Cache-Control': 'no-store',
};
