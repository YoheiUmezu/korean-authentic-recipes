import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
export const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
export const read = (rel) => fs.readFileSync(path.join(ROOT, rel), 'utf8');
export const readJson = (rel) => JSON.parse(read(rel));
export const tmpDir = (p = 'krd-test-') => fs.mkdtempSync(path.join(os.tmpdir(), p));
export const rm = (d) => fs.rmSync(d, { recursive: true, force: true });
