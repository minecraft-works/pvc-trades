/**
 * Route vectors (ADR-051): inputs and the visiting order the website computes
 * for them, which the game mod's port must compute too (ADR-004, ADR-050).
 * Three files in docs/contracts, one vector per line:
 *
 * - `route-vectors.json`: the shortest order (`computeOptimalOrder`) of
 *   `points` (`[x, z, world]`) from `origin` (`{ x, z, world }`, or null for
 *   spawn), as indices into `points`;
 * - `cart-order-vectors.json`: a dynamic route (`orderCartItems`): as above,
 *   with `steps` (a flip's or chain's place, null for none) per point;
 * - `static-route-vectors.json`: a static route (`orderStatic`): `points` and
 *   `steps`, and `saved`, the saved order as indices into `points` (an index
 *   past the points is a trade no longer in the cart).
 *
 * The inputs are data: add a vector to a file (any `order`) and run
 * `npm run contracts:generate`, which computes every `order` again.
 *
 * @module scripts/contracts/route-vectors
 */

import * as v from 'valibot';

import type { CartItem } from '../../src/cart/cart-item.js';
import { orderCartItems } from '../../src/cart/cart-order.js';
import { orderStatic } from '../../src/cart/static-route.js';
import { computeOptimalOrder, type RoutePoint } from '../../src/routing/route-optimizer.js';
import { getTradeKey } from '../../src/trade-key.js';
import type { Trade } from '../../src/types.js';

const PointSchema = v.strictTuple([v.number(), v.number(), v.string()]);
const OriginSchema = v.nullable(v.object({ x: v.number(), z: v.number(), world: v.string() }));
const IndexSchema = v.pipe(v.number(), v.safeInteger(), v.minValue(0));
const StepsSchema = v.array(v.nullable(IndexSchema));
const Order = v.array(IndexSchema);

const OptimizerVectorSchema = v.strictObject({ origin: OriginSchema, points: v.array(PointSchema), order: Order });
const CartOrderVectorSchema = v.strictObject({ origin: OriginSchema, points: v.array(PointSchema), steps: StepsSchema, order: Order });
const StaticRouteVectorSchema = v.strictObject({ points: v.array(PointSchema), steps: StepsSchema, saved: v.array(IndexSchema), order: Order });

type Point = v.InferOutput<typeof PointSchema>;
type OptimizerVector = v.InferOutput<typeof OptimizerVectorSchema>;
type CartOrderVector = v.InferOutput<typeof CartOrderVectorSchema>;
type StaticRouteVector = v.InferOutput<typeof StaticRouteVectorSchema>;

/**
 * A point as the optimiser takes it
 * @param point - `[x, z, world]`
 * @returns Route point
 */
function routePoint(point: Point): RoutePoint {
    const [x, z, world] = point;
    return { x, z, world };
}

/**
 * A cart item at a point: a trade of its own (its key names its index, so
 * points at one place stay apart), with its step
 * @param point - `[x, z, world]`
 * @param index - Its index
 * @param step - Its place in a flip's or chain's order, or null
 * @returns Cart item
 */
function cartItem(point: Point, index: number, step: number | null | undefined): CartItem {
    const [x, z, world] = point;
    const item = { type: 'DIAMOND', name: '', amount: 1 };
    const trade: Trade = {
        x, z, world,
        y: 64,
        item1: item, resultItem: item, stock: 1, displayStock: 1,
        resultText: '', costText: '', loreText: '', shulkerItems: undefined,
        resultName: `Point ${String(index)}`, resultAmount: 1, costName: 'Diamond',
    };
    return { trade, quantity: 1, ...(step !== null && step !== undefined && { step }) };
}

/**
 * The order of a shortest-route vector
 * @param vector - Its input
 * @returns Indices into its points
 */
function optimizerOrder(vector: OptimizerVector): number[] {
    return computeOptimalOrder(vector.points.map(point => routePoint(point)), vector.origin ?? undefined);
}

/**
 * The order of a dynamic route vector
 * @param vector - Its input
 * @returns Indices into its points
 */
function cartOrder(vector: CartOrderVector): number[] {
    const items = vector.points.map((point, index) => cartItem(point, index, vector.steps[index]));
    return orderCartItems(items, vector.origin ?? undefined).map(item => items.indexOf(item));
}

/**
 * The order of a static route vector
 * @param vector - Its input
 * @returns Indices into its points
 */
function staticOrder(vector: StaticRouteVector): number[] {
    const items = vector.points.map((point, index) => cartItem(point, index, vector.steps[index]));
    const saved = vector.saved.map(index => {
        const item = items[index];
        return item ? getTradeKey(item.trade) : `gone ${String(index)}`;
    });
    return orderStatic(items, saved).map(item => items.indexOf(item));
}

/** A vector file: its path, how to read a vector and how to compute its order */
interface VectorFile {
    readonly path: string;
    readonly recompute: (vector: unknown, line: number) => object;
}

/**
 * A vector file's entry
 * @param path - From the repository root
 * @param schema - A vector's schema
 * @param order - Computes its order
 * @returns Entry
 */
function vectorFile<T extends { readonly order: readonly number[] }>(path: string, schema: v.GenericSchema<unknown, T>, order: (vector: T) => number[]): VectorFile {
    return {
        path,
        recompute: (vector, line) => {
            const parsed = v.safeParse(schema, vector);
            if (!parsed.success) { throw new Error(`${path}, vector ${String(line)}: ${parsed.issues[0].message}`); }
            return { ...parsed.output, order: order(parsed.output) };
        },
    };
}

/** The vector files */
const VECTOR_FILES: readonly VectorFile[] = [
    vectorFile('docs/contracts/route-vectors.json', OptimizerVectorSchema, optimizerOrder),
    vectorFile('docs/contracts/cart-order-vectors.json', CartOrderVectorSchema, cartOrder),
    vectorFile('docs/contracts/static-route-vectors.json', StaticRouteVectorSchema, staticOrder),
];

/**
 * Write vectors as the files hold them: a JSON array, one vector per line
 * @param vectors - Vectors
 * @returns Text
 */
function formatVectors(vectors: readonly object[]): string {
    return `[\n${vectors.map(vector => JSON.stringify(vector)).join(',\n')}\n]\n`;
}

/**
 * The vector files with every order computed again by the website's code
 * @param read - Reads a file of the repository, by path from its root
 * @returns Their text by path
 */
export function routeVectorFiles(read: (path: string) => string): ReadonlyMap<string, string> {
    return new Map(VECTOR_FILES.map(({ path, recompute }) => {
        const vectors: unknown = JSON.parse(read(path));
        if (!Array.isArray(vectors)) { throw new TypeError(`${path} is not an array`); }
        return [path, formatVectors(vectors.map((vector: unknown, line) => recompute(vector, line)))];
    }));
}
