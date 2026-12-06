import { describe, expect, test } from 'vitest';

import { hasUnsafeParse } from './parse-safety.js';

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
