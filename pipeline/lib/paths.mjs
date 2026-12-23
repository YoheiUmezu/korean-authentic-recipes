import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

export const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');

/** data/collected (curated live data, gitignored) wins whenever it holds records; otherwise the committed SAMPLE data/source. */
export function defaultSourceDir(root = ROOT) {
  const collected = path.join(root, 'data', 'collected');
  const has = fs.existsSync(collected) && fs.readdirSync(collected).some((f) => f.endsWith('.json'));
  return has ? collected : path.join(root, 'data', 'source');
}
export const defaults = {
  dictionary: path.join(ROOT, 'data', 'ingredients.dictionary.json'),
  categories: path.join(ROOT, 'data', 'categories.json'),
  regions: path.join(ROOT, 'data', 'regions.json'), // 道・市→地域: single source of truth
  // The sample dataset lives in data/source (kept for tests). Curated records live in data/collected (never committed: third-party derived);
  // when it exists the default source switches to it, so a sample run can never overwrite the collected output.
  source: defaultSourceDir(),
  extracted: path.join(ROOT, 'data', 'extracted'),
  raw: path.join(ROOT, 'raw'),
  db: path.join(ROOT, 'build', 'recipes.sqlite'),
  buildDir: path.join(ROOT, 'build'),
  outData: path.join(ROOT, 'web', 'public', 'data'),
};
