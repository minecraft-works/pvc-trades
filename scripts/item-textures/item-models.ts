/**
 * How the game draws an item in the inventory, read from the jar's item and
 * model files (ADR-057): the textures of a flat item, bottom layer first, or
 * the three visible faces of a block drawn as a cube. Pure: the files come in
 * through `read`. Used by scripts/generate-item-textures.ts.
 *
 * @module scripts/item-textures/item-models
 */

/** A file of the jar, parsed, by its path under `assets/minecraft/` (`models/item/diamond.json`) */
export type ReadJson = (path: string) => unknown;

/** How an item is drawn: texture paths under `textures/` (`item/diamond`) */
export type ResolvedModel = { readonly layers: readonly string[] } | { readonly cube: readonly [top: string, left: string, right: string] };

type JsonObject = Readonly<Record<string, unknown>>;

/** Parents up to this depth: real chains are a handful long */
const MAX_PARENTS = 16;

/**
 * Whether a value is a JSON object
 * @param value - Anything
 * @returns True for an object that isn't an array
 */
function isObject(value: unknown): value is JsonObject {
    return typeof value === 'object' && value !== null && !Array.isArray(value);
}

/**
 * A resource location without its `minecraft:` namespace
 * @param location - `minecraft:item/diamond` or `item/diamond`
 * @returns `item/diamond`, or undefined for another namespace
 */
function vanillaPath(location: string): string | undefined {
    const [namespace, path] = location.includes(':') ? location.split(':', 2) : ['minecraft', location];
    return namespace === 'minecraft' ? path : undefined;
}

/**
 * The model node of a list's first entry (a select's case, a range's entry)
 * @param list - The list
 * @returns Its `model`, or undefined
 */
function firstModel(list: unknown): unknown {
    const first: unknown = Array.isArray(list) ? list[0] : undefined;
    return isObject(first) ? first['model'] : undefined;
}

/**
 * The model node of a `display_context` select case that matches `'gui'`
 * (e.g. trident and spyglass use a 2D sprite in inventory GUIs and a 3D special model in hand)
 * @param node - A select node
 * @returns The GUI case's `model`, or undefined
 */
function guiCaseModel(node: JsonObject): unknown {
    const property = typeof node['property'] === 'string' ? node['property'].replace(/^minecraft:/, '') : '';
    if (property !== 'display_context' || !Array.isArray(node['cases'])) { return undefined; }
    for (const entry of node['cases']) {
        if (!isObject(entry)) { continue; }
        const when: unknown = entry['when'];
        if (when === 'gui' || (Array.isArray(when) && when.includes('gui'))) { return entry['model']; }
    }
    return undefined;
}

/**
 * The plain model an item model points at: the GUI case of a display_context
 * select, the fallback of another choice, the first of a composite, or the
 * base model of a special model (chest, shulker box, shield)
 * @param start - An item model node (`{ type: 'minecraft:model', model: ... }`, a select, a condition, ...)
 * @returns The model's location, or undefined
 */
export function plainModel(start: unknown): string | undefined {
    let node = start;
    for (let depth = 0; depth <= MAX_PARENTS && isObject(node); depth++) {
        const type = typeof node['type'] === 'string' ? node['type'].replace(/^minecraft:/, '') : '';
        if (type === 'model') { return typeof node['model'] === 'string' ? node['model'] : undefined; }
        if (type === 'special') { return typeof node['base'] === 'string' ? node['base'] : undefined; }
        const models: unknown = node['models'];
        const firstPart: unknown = Array.isArray(models) ? models[0] : undefined;
        node = type === 'composite' ? firstPart : guiCaseModel(node) ?? node['fallback'] ?? node['on_false'] ?? firstModel(node['cases']) ?? firstModel(node['entries']);
    }
    return undefined;
}

/**
 * Add a model's textures to those of its children, which win
 * @param textures - The textures so far
 * @param model - The model
 */
function mergeTextures(textures: Record<string, string>, model: Readonly<Record<string, unknown>>): void {
    if (!isObject(model['textures'])) { return; }
    for (const [key, value] of Object.entries(model['textures'])) {
        if (typeof value === 'string' && !(key in textures)) { textures[key] = value; }
    }
}

/**
 * A model with its parents: their names, and the textures with the child's winning
 * @param location - The model's location
 * @param read - Reads a jar file
 * @returns The chain's locations (the model first) and the merged textures
 */
function modelChain(location: string, read: ReadJson): { readonly chain: readonly string[]; readonly textures: Readonly<Record<string, string>> } {
    const chain: string[] = [];
    const textures: Record<string, string> = {};
    let current: string | undefined = location;
    while (current !== undefined && chain.length < MAX_PARENTS) {
        const path = vanillaPath(current);
        chain.push(path ?? current);
        const model = path === undefined ? undefined : read(`models/${path}.json`);
        if (!isObject(model)) { break; }
        mergeTextures(textures, model);
        current = typeof model['parent'] === 'string' ? model['parent'] : undefined;
    }
    return { chain, textures };
}

/**
 * A texture variable's texture, following `#side` references
 * @param textures - The merged textures
 * @param key - The variable
 * @returns Its path under `textures/`, or undefined
 */
function texture(textures: Readonly<Record<string, string>>, key: string | undefined): string | undefined {
    let value = key === undefined ? undefined : textures[key];
    for (let step = 0; value?.startsWith('#') && step < MAX_PARENTS; step++) { value = textures[value.slice(1)]; }
    return value === undefined || value.startsWith('#') ? undefined : vanillaPath(value);
}

/**
 * The first variable a model has
 * @param textures - The merged textures
 * @param keys - The variables, in order of preference
 * @returns Its texture, or undefined
 */
function firstTexture(textures: Readonly<Record<string, string>>, keys: readonly string[]): string | undefined {
    for (const key of keys) {
        const found = texture(textures, key);
        if (found) { return found; }
    }
    return undefined;
}

/**
 * How a model is drawn in the inventory: flat layers for generated sprites, or
 * a 3-face cube for full blocks, custom-shaped blocks (dragon egg, stairs,
 * slabs) and special models whose base carries a particle texture (chests,
 * shulker boxes)
 * @param location - The model's location (`minecraft:item/diamond`, `minecraft:block/dragon_egg`)
 * @param read - Reads a jar file
 * @returns Flat layers, a cube's faces, or undefined when the model has no usable textures
 */
function resolveModel(location: string, read: ReadJson): ResolvedModel | undefined {
    const { chain, textures } = modelChain(location, read);
    if (chain.some(name => name === 'item/generated' || name === 'builtin/generated')) {
        const layers: string[] = [];
        for (let layer = 0; texture(textures, `layer${layer}`) !== undefined; layer++) { layers.push(texture(textures, `layer${layer}`) ?? ''); }
        return layers.length > 0 ? { layers } : undefined;
    }
    const top = firstTexture(textures, ['up', 'top', 'end', 'all', 'texture', 'wool', 'plank', 'side', 'particle']);
    const left = firstTexture(textures, ['south', 'front', 'side', 'all', 'texture', 'wool', 'plank', 'particle']);
    const right = firstTexture(textures, ['east', 'side', 'all', 'texture', 'wool', 'plank', 'particle']);
    return top && left && right ? { cube: [top, left, right] } : undefined;
}

/**
 * How an item type is drawn in the inventory
 * @param id - The item's id, lowercase (`coal_ore`)
 * @param read - Reads a jar file
 * @returns Flat layers, a cube's faces, or undefined
 */
export function resolveItem(id: string, read: ReadJson): ResolvedModel | undefined {
    const item = read(`items/${id}.json`);
    const location = isObject(item) ? plainModel(item['model']) : undefined;
    return location === undefined ? undefined : resolveModel(location, read);
}
