/**
 * Download the live shop data for local development (`public/data.json`).
 * The app reads that file only when running on localhost; production fetches
 * `config.dataUrl` directly.
 */
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';

import * as v from 'valibot';

import { AppConfigGuard } from '../src/app-config';
import { ShopDataSchema } from '../src/data-loader/shop-data-schema';
import { validate } from '../src/guards';

const config = validate(AppConfigGuard, JSON.parse(readFileSync('public/config.json', 'utf8')));
if (!config) {
    throw new Error('Invalid config.json');
}

const response = await fetch(config.dataUrl);
if (!response.ok) {
    throw new Error(`${config.dataUrl} returned ${String(response.status)}`);
}

const data: unknown = await response.json();
const parsed = v.safeParse(ShopDataSchema, data);
if (!parsed.success) {
    throw new Error('Shop data does not match ShopDataSchema');
}

mkdirSync('public', { recursive: true });
writeFileSync('public/data.json', JSON.stringify(data));
console.log(`Saved ${String(parsed.output.data.length)} shops to public/data.json`);
