/**
 * Checks that keep the scenarios honest (run by scripts/check-scenarios.ts):
 *
 * - A step definition uses what its sentence says: no `_`-prefixed (ignored)
 *   parameter and no empty body. A step that ignores its numbers or names lets
 *   a scenario claim what it never checks.
 * - Every feature file has a scenario tagged `@error`, `@touch` and `@keyboard`
 *   (AGENTS.md, Definition of done), or lets one off with a feature tag
 *   (`@no-touch`) and a comment that says why (`# @no-touch: <reason>`); the
 *   files that don't yet are listed in a baseline that may only shrink.
 * - No step definition is left unused (read from `bddgen export --unused-steps`):
 *   an unused step is what a deleted scenario left behind.
 */

/** The tags every feature file needs at least one scenario of (besides its happy path) */
export const REQUIRED_TAGS = ['error', 'touch', 'keyboard'] as const;

/** A tag of {@link REQUIRED_TAGS} */
export type RequiredTag = (typeof REQUIRED_TAGS)[number];

/** Scenarios not built yet: they prove nothing */
const NOT_BUILT = new Set(['wip', 'skip']);

/** A feature tag that lets a file off a required tag: `@no-touch` */
const EXEMPT = 'no-';

/** A step definition that claims more than it checks */
export interface StepProblem {
    readonly line: number;
    /** The step's pattern, as written */
    readonly step: string;
    readonly problem: string;
}

/** A step definition's call: its pattern and callback follow */
const STEP_CALL = /\b(?:Given|When|Then)\(/gu;

/**
 * The index of the brace that closes the one at `open`
 * @param source - Source text
 * @param open - Index of an opening brace
 * @returns Index of its closing brace, or the end of the text
 */
function closingBrace(source: string, open: number): number {
    let depth = 0;
    for (let index = open; index < source.length; index++) {
        const char = source[index];
        if (char === '{') {
            depth++;
        } else if (char === '}') {
            depth--;
            if (depth === 0) { return index; }
        }
    }
    return source.length;
}

/**
 * The index just after a quoted string, template or regular expression literal
 * @param source - Source text
 * @param start - Index of its opening quote, backtick or slash
 * @returns Index after its closing one (and a regular expression's flags)
 */
function literalEnd(source: string, start: number): number {
    const quote = source[start];
    let inClass = false;
    let index = start + 1;
    for (; index < source.length; index++) {
        const char = source[index];
        if (char === '\\') {
            index++;
        } else if (quote === '/' && (char === '[' || char === ']')) {
            inClass = char === '[';
        } else if (char === quote && !inClass) {
            break;
        }
    }
    index++;
    while (quote === '/' && /[a-z]/u.test(source[index] ?? '')) { index++; }
    return index;
}

/** A step definition as written: its pattern, parameter list and body */
interface StepDefinition {
    readonly step: string;
    readonly parameters: string;
    /** Undefined for an expression body */
    readonly body: string | undefined;
}

/**
 * Read the step definition whose call starts at `index`
 * @param source - Source text
 * @param index - Index just after `Given(`, `When(` or `Then(`
 * @returns The definition, or undefined when it is no literal pattern and arrow callback
 */
function readStep(source: string, index: number): StepDefinition | undefined {
    let at = index;
    while (/\s/u.test(source[at] ?? '')) { at++; }
    const patternStart = at;
    if (source.startsWith('String.raw`', at)) { at += 'String.raw'.length; }
    if (!['\'', '"', '`', '/'].includes(source[at] ?? '')) { return undefined; }
    const step = source.slice(patternStart, literalEnd(source, at));
    const open = source.indexOf('(', patternStart + step.length);
    const close = source.indexOf(')', open);
    const arrow = source.indexOf('=>', close);
    if (open === -1 || close === -1 || arrow === -1) { return undefined; }
    const bodyStart = arrow + 2 + (/^\s*/u.exec(source.slice(arrow + 2))?.[0].length ?? 0);
    const body = source[bodyStart] === '{' ? source.slice(bodyStart + 1, closingBrace(source, bodyStart)) : undefined;
    return { step, body, parameters: source.slice(open + 1, close) };
}

/**
 * The name of a parameter as written, without its type
 * @param part - E.g. ` name: string`
 * @returns E.g. "name"
 */
function parameterName(part: string): string {
    const colon = part.indexOf(':');
    return (colon === -1 ? part : part.slice(0, colon)).trim();
}

/**
 * The names of a step callback's parameters after its fixtures
 * @param list - The parameter list as written, e.g. `{ page }, name: string`
 * @returns The names, e.g. ["name"]
 */
function stepParameters(list: string): string[] {
    const afterFixtures = list.includes('}') ? list.slice(list.indexOf('}') + 1) : list;
    return (afterFixtures.match(/[^,]+/gu) ?? []).map(part => parameterName(part)).filter(name => name.length > 0);
}

/**
 * A body without its comments
 * @param body - Source text
 * @returns The code left, trimmed
 */
function withoutComments(body: string): string {
    let code = body;
    for (let start = code.indexOf('/*'); start !== -1; start = code.indexOf('/*')) {
        const end = code.indexOf('*/', start + 2);
        code = code.slice(0, start) + (end === -1 ? '' : code.slice(end + 2));
    }
    return code.split('\n').map(line => (line.includes('//') ? line.slice(0, line.indexOf('//')) : line)).join('\n').trim();
}

/**
 * Find the step definitions of a step file that ignore a parameter or do nothing
 * @param source - A features/steps/*.ts file
 * @returns Its problems, in order
 * @example
 * findStepProblems("Then('the distance should be {int} blocks', async ({ page }, _distance: number) => { … })")
 * // [{ line: 1, step: "'the distance should be {int} blocks'", problem: 'ignores its parameter _distance' }]
 */
export function findStepProblems(source: string): StepProblem[] {
    const problems: StepProblem[] = [];
    for (const match of source.matchAll(STEP_CALL)) {
        const definition = readStep(source, match.index + match[0].length);
        if (!definition) { continue; }
        const { step, parameters, body } = definition;
        const line = source.slice(0, match.index).split('\n').length;
        const ignored = stepParameters(parameters).filter(parameter => parameter.startsWith('_'));
        for (const name of ignored) {
            problems.push({ line, step, problem: `ignores its parameter ${name}` });
        }
        if (body !== undefined && withoutComments(body) === '') {
            problems.push({ line, step, problem: 'does nothing: it only documents what the scenario says' });
        }
    }
    return problems;
}

/**
 * The tags of a tag line
 * @param line - A line of a feature file, trimmed
 * @returns Its tags without the @, or none when it is no tag line
 */
function tagsOf(line: string): string[] {
    return line.startsWith('@') ? (line.match(/@\S+/gu) ?? []).map(word => word.slice(1)) : [];
}

/**
 * The required tags a feature file has no built scenario of (nor lets off
 * with a feature tag `@no-touch`, `@no-keyboard` or `@no-error`)
 * @param source - A features/*.feature file
 * @returns The missing tags, in {@link REQUIRED_TAGS} order
 */
export function missingTags(source: string): RequiredTag[] {
    const found = new Set<string>();
    let pending: string[] = [];
    let featureTags: string[] = [];
    let inherited: string[] = [];
    let scenario: string[] | undefined;
    const count = (tags: readonly string[]): void => {
        if (!tags.some(tag => NOT_BUILT.has(tag))) { for (const tag of tags) { found.add(tag); } }
    };
    for (const raw of source.split('\n')) {
        const line = raw.trim();
        if (line.startsWith('#')) { continue; }
        if (line.startsWith('@')) {
            pending.push(...tagsOf(line));
        } else if (/^(?:Feature|Rule):/u.test(line)) {
            // A rule's tags add to the feature's for the scenarios under it, until the next rule
            if (line.startsWith('Feature')) { featureTags = pending; }
            inherited = line.startsWith('Feature') ? pending : [...featureTags, ...pending];
            pending = [];
        } else if (/^(?:Scenario|Scenario Outline|Scenario Template|Example):/u.test(line)) {
            scenario = [...inherited, ...pending];
            pending = [];
            count(scenario);
        } else if (line.startsWith('Examples:') && scenario) {
            count([...scenario, ...pending]);
            pending = [];
        }
    }
    const exempt = new Set(featureTags.filter(tag => tag.startsWith(EXEMPT)).map(tag => tag.slice(EXEMPT.length)));
    return REQUIRED_TAGS.filter(tag => !found.has(tag) && !exempt.has(tag));
}

/**
 * The feature tags that let a file off a required tag without saying why: each
 * `@no-touch` (or `-keyboard`, `-error`) needs a comment `# @no-touch: <reason>`
 * above the `Feature:` line
 * @param source - A features/*.feature file
 * @returns The unexplained ones (and any `@no-…` of a tag that isn't required), e.g. ["no-touch"]
 */
export function unexplainedExemptions(source: string): string[] {
    const header = source.split('\n').map(line => line.trim());
    const end = header.findIndex(line => line.startsWith('Feature:'));
    const lines = end === -1 ? header : header.slice(0, end);
    const tags = lines.filter(line => line.startsWith('@')).flatMap(line => tagsOf(line)).filter(tag => tag.startsWith(EXEMPT));
    const required = new Set<string>(REQUIRED_TAGS);
    return tags.filter((tag) => {
        const reason = lines.find(line => line.startsWith('#') && line.slice(1).trim().startsWith(`@${tag}:`));
        const explained = reason !== undefined && reason.slice(reason.indexOf(':') + 1).trim().length > 0;
        return !required.has(tag.slice(EXEMPT.length)) || !explained;
    });
}

/** Feature files and the required tags they lack */
export type TagReport = Readonly<Record<string, readonly RequiredTag[]>>;

/** How the tags found compare with the baseline */
export interface TagComparison {
    /** "file: tag" lacking, and not in the baseline */
    readonly missing: readonly string[];
    /** "file: tag" in the baseline that a scenario has now (or whose file is gone) */
    readonly stale: readonly string[];
}

/**
 * Compare what the feature files lack with what the baseline lets off
 * @param found - Every feature file and the tags it lacks
 * @param baseline - The files and tags let off for now
 * @returns What fails: new gaps, and entries to delete from the baseline
 */
export function compareTags(found: TagReport, baseline: TagReport): TagComparison {
    const entries = (report: TagReport): Set<string> =>
        new Set(Object.entries(report).flatMap(([file, tags]) => tags.map(tag => `${file}: @${tag}`)));
    const now = entries(found);
    const allowed = entries(baseline);
    return {
        missing: [...now].filter(entry => !allowed.has(entry)).toSorted((a, b) => a.localeCompare(b)),
        stale: [...allowed].filter(entry => !now.has(entry)).toSorted((a, b) => a.localeCompare(b)),
    };
}

/**
 * The baseline without what no longer lacks (never adding anything)
 * @param found - Every feature file and the tags it lacks
 * @param baseline - The current baseline
 * @returns The shrunk baseline, files sorted, without empty entries
 */
export function shrinkTags(found: TagReport, baseline: TagReport): TagReport {
    const shrunk: Record<string, RequiredTag[]> = {};
    for (const file of Object.keys(baseline).toSorted((a, b) => a.localeCompare(b))) {
        const kept = (baseline[file] ?? []).filter(tag => found[file]?.includes(tag) === true);
        if (kept.length > 0) { shrunk[file] = kept; }
    }
    return shrunk;
}

/**
 * The unused step definitions in the output of `bddgen export --unused-steps`
 * @param output - Its console output
 * @returns The table's rows ("pattern │ location"), or undefined when the output has no count
 */
export function parseUnusedSteps(output: string): string[] | undefined {
    if (!/Unused steps \(\d+\)/u.test(output)) { return undefined; }
    return output.split('\n')
        .filter(line => line.startsWith('│') && !line.includes('Pattern / Text'))
        .map(line => line.split('│').map(cell => cell.trim()).filter(Boolean).join('  '));
}
