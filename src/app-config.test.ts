/**
 * Unit tests for src/app-config.ts
 */
import { readFile } from 'node:fs/promises';
import path from 'node:path';

import * as v from 'valibot';
import { describe, expect, test } from 'vitest';

import { AppConfigSchema } from './app-config.js';

// String constants to avoid duplication
const CONFIG_JSON = 'config.json';

describe('config.json file validation', () => {
    test('dataUrl points to remote API, not a local file', async () => {
        const raw = await readFile(path.resolve(__dirname, '..', 'public', CONFIG_JSON), 'utf8');
        const json: unknown = JSON.parse(raw);
        const result = v.safeParse(AppConfigSchema, json);
        expect(result.success).toBe(true);
        if (!result.success) { return; }
        expect(result.output.dataUrl).toMatch(/^https?:\/\//);
        expect(result.output.dataUrl).not.toMatch(/^\.[\\/]/);
    });
});
