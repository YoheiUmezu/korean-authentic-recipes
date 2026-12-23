// Image conversion helpers (sharp). Dish photos 600–800px wide, ingredient thumbs 128–256px, all WebP.
import fs from 'node:fs';
import path from 'node:path';
import sharp from 'sharp';

export const SIZES = {
  recipe: { width: 720, height: 540 },        // dish: 600–800 px wide
  ingredient: { width: 192, height: 192 },    // thumb: 128–256 px
  fallbackCategory: { width: 192, height: 192 },
  fallbackCourse: { width: 720, height: 540 },
};

export async function svgToWebp(svg, file, { quality = 82 } = {}) {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const buf = await sharp(Buffer.from(svg)).webp({ quality, effort: 4 }).toBuffer();
  return writeIfChanged(file, buf);
}

/** Convert a real photo (jpg/png/webp/avif…) → WebP, cover-cropped to the target box. */
export async function photoToWebp(input, file, { width, height, quality = 80 }) {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const buf = await sharp(input).rotate().resize(width, height, { fit: 'cover', withoutEnlargement: false }).webp({ quality, effort: 4 }).toBuffer();
  return writeIfChanged(file, buf);
}

function writeIfChanged(file, buf) {
  if (fs.existsSync(file) && fs.readFileSync(file).equals(buf)) return false;
  fs.writeFileSync(file, buf);
  return true;
}
