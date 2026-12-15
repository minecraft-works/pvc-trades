/**
 * Routes that take no query string: one URL each, so every request can come
 * from the edge cache.
 *
 * @module workers/history/routes/no-query
 */

import { error } from '../../shared/http.js';
import type { RouteHandler } from '../../shared/router.js';

/**
 * A route that answers 400 to any query string
 * @param name - What the error message calls it, e.g. `trends`
 * @param respond - Answers a request without a query
 * @returns The route's handler
 */
export function withoutQuery<C>(name: string, respond: RouteHandler<C>): RouteHandler<C> {
    return (request, context, parameters) => (new URL(request.url).search === ''
        ? respond(request, context, parameters)
        : error(400, `${name} takes no query`));
}
