import { describe, expect, test } from 'vitest';

import { hasAssertedJson, hasUnsafeParse } from './parse-safety.js';

describe('hasUnsafeParse', () => {
    test.each([
        'const data = v.parse(Schema, input);',
        'const data = await v.parseAsync(Schema, input);',
        'const data = parse(Schema, input);',
        'const read = v.parser(Schema);',
        'const read = v.parserAsync(Schema);',
        'const data = Schema.parse(input);',
        'const data = JSON.parse(text) && v.parse(Schema, input);',
    ])('flags %s', line => {
        expect(hasUnsafeParse(line)).toBe(true);
    });

    test.each([
        'const parsed = v.safeParse(Schema, input);',
        'const parsed = await v.safeParseAsync(Schema, input);',
        'const read = v.safeParser(Schema);',
        'const value: unknown = JSON.parse(text);',
        'const ms = Date.parse(run.created_at);',
        'const count = Number.parseInt(text, 10);',
        'function parse(text: string): Batch {',
        'const data = v.parse(Schema, input); // parse-safety-ignore',
    ])('accepts %s', line => {
        expect(hasUnsafeParse(line)).toBe(false);
    });
});

describe('hasAssertedJson', () => {
    test.each([
        'const config = JSON.parse(text) as AppConfig;',
        'const config = (await response.json()) as AppConfig;',
        'return await response.json() as { items: Item[] };',
    ])('flags %s', line => {
        expect(hasAssertedJson(line)).toBe(true);
    });

    test.each([
        'const value: unknown = JSON.parse(text);',
        'const value = JSON.parse(text) as unknown;',
        'const config = g.validate(AppConfigGuard, await response.json());',
        'const value = JSON.parse(text) as Config; // parse-safety-ignore',
    ])('accepts %s', line => {
        expect(hasAssertedJson(line)).toBe(false);
    });
});
