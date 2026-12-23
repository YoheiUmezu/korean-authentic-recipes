// Generates the PWA icons (web/public/icons/*) from SVG with sharp. Re-run: node scripts/make-icons.mjs
// World: 조각보 (jogakbo) — a small patchwork wrapping cloth: natural-dye patches joined by visible seams,
// with a running-stitch line inside the frame. No lettering (no font dependency, nothing to mis-render).
import sharp from 'sharp';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const OUT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../web/public/icons');
const COTTON = '#ecebe4', INK = '#27211b', INDIGO = '#2d4372', RED = '#8a3a30', GARDENIA = '#c29a2e', PINE = '#3f5f4a', ONGGI = '#7a5236', GROMWELL = '#5e3f6b';

// 3 columns × 3 rows of uneven patches (fractions of the inner square), one 소목-red patch off-centre as the accent.
const COLS = [0, 0.38, 0.7, 1], ROWS = [0, 0.3, 0.64, 1];
const FILL = [[INDIGO, COTTON, GARDENIA], [COTTON, RED, PINE], [ONGGI, INDIGO, COTTON]];
function patchwork(x0, y0, size, seam = size * 0.012) {
  let s = '';
  for (let r = 0; r < 3; r++) for (let c = 0; c < 3; c++) {
    const x = x0 + COLS[c] * size, y = y0 + ROWS[r] * size, w = (COLS[c + 1] - COLS[c]) * size, h = (ROWS[r + 1] - ROWS[r]) * size;
    s += `<rect x="${x.toFixed(1)}" y="${y.toFixed(1)}" width="${w.toFixed(1)}" height="${h.toFixed(1)}" fill="${FILL[r][c]}"/>`;
    s += `<rect x="${(x + seam * 2.2).toFixed(1)}" y="${(y + seam * 2.2).toFixed(1)}" width="${(w - seam * 4.4).toFixed(1)}" height="${(h - seam * 4.4).toFixed(1)}" fill="none" stroke="${FILL[r][c] === COTTON ? INK : COTTON}" stroke-opacity=".5" stroke-width="${(seam * 0.7).toFixed(1)}" stroke-dasharray="${(seam * 3).toFixed(1)} ${(seam * 2.4).toFixed(1)}"/>`;
  }
  for (const f of COLS.slice(1, 3)) s += `<line x1="${x0 + f * size}" y1="${y0}" x2="${x0 + f * size}" y2="${y0 + size}" stroke="${INK}" stroke-opacity=".55" stroke-width="${seam}"/>`;
  for (const f of ROWS.slice(1, 3)) s += `<line x1="${x0}" y1="${y0 + f * size}" x2="${x0 + size}" y2="${y0 + f * size}" stroke="${INK}" stroke-opacity=".55" stroke-width="${seam}"/>`;
  return s;
}
const wrap = (inner) => `<svg xmlns="http://www.w3.org/2000/svg" width="512" height="512" viewBox="0 0 512 512">${inner}</svg>`;
// any / apple: cotton ground, patchwork inside a thin ink frame
const anySvg = wrap(`<rect width="512" height="512" fill="${COTTON}"/>${patchwork(64, 64, 384)}<rect x="64" y="64" width="384" height="384" fill="none" stroke="${INK}" stroke-width="6"/>`);
// maskable: full-bleed patchwork, the red accent patch stays inside the central 80% safe zone
const maskSvg = wrap(`${patchwork(0, 0, 512, 6)}`);
const faviconSvg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64"><rect width="64" height="64" fill="${COTTON}"/>${patchwork(4, 4, 56, 0.9).replace(/stroke-dasharray="[^"]*"/g, '')}<rect x="4" y="4" width="56" height="56" fill="none" stroke="${INK}" stroke-width="1.5"/></svg>`;

const png = (svg, size, file) => sharp(Buffer.from(svg)).resize(size, size).png({ compressionLevel: 9 }).toFile(path.join(OUT, file));
fs.mkdirSync(OUT, { recursive: true });
await Promise.all([
  png(anySvg, 192, 'icon-192.png'), png(anySvg, 512, 'icon-512.png'),
  png(maskSvg, 192, 'maskable-192.png'), png(maskSvg, 512, 'maskable-512.png'),
  png(anySvg, 180, 'apple-touch-icon.png'),
  png(faviconSvg, 32, 'favicon-32.png'),
]);
fs.writeFileSync(path.join(OUT, 'favicon.svg'), faviconSvg);
console.log('icons written to', OUT);
