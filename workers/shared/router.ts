/**
 * A method and path table for the Workers (ADR-055): the first route whose
 * path and method match answers; a path no route has is the fallback's
 * `notFound`, a known path asked with another method its `methodNotAllowed`.
 *
 * @module workers/shared/router
 */

/** Answers one route; `parameters` are the named groups of a RegExp path */
export type RouteHandler<C> = (request: Request, context: C, parameters: Readonly<Record<string, string | undefined>>) => Response | Promise<Response>;

/** One row of the table: a path is exact text, or a RegExp that must match the whole path */
export interface Route<C> {
    readonly method: string;
    readonly path: string | RegExp;
    readonly handle: RouteHandler<C>;
}

/** What answers when no route does */
export interface RouteFallbacks<C> {
    readonly notFound: (request: Request, context: C) => Response | Promise<Response>;
    readonly methodNotAllowed: (request: Request, context: C) => Response | Promise<Response>;
}

/** Any path */
export const ANY_PATH = /.*/u;

/**
 * The parameters of a path that matches a route's
 * @param path - The route's path
 * @param pathname - The request's path
 * @returns Its parameters, or undefined when it doesn't match
 */
function matchPath(path: string | RegExp, pathname: string): Readonly<Record<string, string | undefined>> | undefined {
    if (typeof path === 'string') { return path === pathname ? {} : undefined; }
    const match = path.exec(pathname);
    return match?.[0] === pathname ? { ...match.groups } : undefined;
}

/**
 * Create a router over a table of routes
 * @param routes - Routes, tried in order
 * @param fallbacks - Answers for an unknown path and for a known path with another method
 * @returns Answers a request
 */
export function createRouter<C>(routes: readonly Route<C>[], fallbacks: RouteFallbacks<C>): (request: Request, context: C) => Promise<Response> {
    return async (request, context) => {
        const { pathname } = new URL(request.url);
        let pathKnown = false;
        for (const route of routes) {
            const parameters = matchPath(route.path, pathname);
            if (parameters === undefined) { continue; }
            if (route.method === request.method) { return route.handle(request, context, parameters); }
            pathKnown = true;
        }
        return pathKnown ? fallbacks.methodNotAllowed(request, context) : fallbacks.notFound(request, context);
    };
}
