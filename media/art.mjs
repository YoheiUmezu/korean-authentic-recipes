// Non-photographic placeholder art for 韓国料理辞典: authored SVG rendered by sharp (WebP).
// World: 조각보 — a patchwork wrapping cloth. Irregular rectangles of natural-dye cloth (쪽 indigo, 소목 red-brown, 치자 gardenia, 솔 pine, 옹기 brown)
// joined by cream seams with a running stitch. NOT photographs: real photos from raw/images replace these when supplied.
// Fonts are system fonts (Apple SD Gothic Neo / Hiragino on macOS); the look therefore depends on the machine that renders them.
export const PALETTE = {
  cotton: '#f3eee3', cottonDeep: '#e6dfce', ink: '#27211b', inkSoft: '#5a5046',
  indigo: '#2d4372', indigoLight: '#8d9bb8', sobok: '#8a3a30', gardenia: '#c29a2e', pine: '#3f5f4a', ongi: '#7a5236', gromwell: '#5e3f6b', teal: '#2a6a66', undyed: '#d9cfb8',
};
const SANS_KO = "'Apple SD Gothic Neo','Noto Sans CJK KR','Noto Sans KR','Malgun Gothic',sans-serif";
const SERIF_KO = "'AppleMyungjo','Noto Serif CJK KR','Noto Serif KR','Batang',serif";
const SANS_JA = "'Hiragino Sans','Hiragino Kaku Gothic ProN','Noto Sans CJK JP','Yu Gothic',sans-serif";

export const REGION_TONE = {
  'seoul-gyeonggi': PALETTE.indigo, gangwon: PALETTE.pine, chungcheong: PALETTE.gardenia, jeolla: PALETTE.sobok,
  gyeongsang: PALETTE.gromwell, jeju: PALETTE.teal, national: PALETTE.ongi, 'north-origin': PALETTE.inkSoft,
};
export const CATEGORY_TONE = {
  meat: PALETTE.sobok, seafood: PALETTE.teal, 'egg-tofu': PALETTE.gardenia, vegetable: PALETTE.pine, aromatic: PALETTE.pine, spice: PALETTE.sobok, sauce: PALETTE.ongi, oil: PALETTE.gardenia,
  grain: PALETTE.undyed, preserved: PALETTE.gromwell, seaweed: PALETTE.teal, sweet: PALETTE.gardenia, stock: PALETTE.indigo,
  'guk-tang': PALETTE.indigo, 'jjigae-jeongol': PALETTE.sobok, 'bap-juk': PALETTE.undyed, myeon: PALETTE.gardenia, 'gui-jjim-jorim': PALETTE.ongi,
  'jeon-namul': PALETTE.pine, 'hoe-naengchae': PALETTE.teal, 'kimchi-jeotgal': PALETTE.gromwell, 'tteok-hangwa': PALETTE.undyed, recipe: PALETTE.indigo,
};
export const esc = (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');

/** Deterministic PRNG from a string (mulberry32 over an FNV-1a hash). */
export function rng(seed) {
  let h = 2166136261;
  for (const c of String(seed)) { h ^= c.codePointAt(0); h = Math.imul(h, 16777619); }
  return () => { h += 0x6d2b79f5; let t = Math.imul(h ^ (h >>> 15), 1 | h); t ^= t + Math.imul(t ^ (t >>> 7), 61 | t); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
}

/** Split a w×h box into `count` irregular rectangles (always splitting the largest one). Deterministic for a seed. */
export function patchLayout(w, h, count, seed) {
  const r = rng(seed);
  let rects = [{ x: 0, y: 0, w, h }];
  while (rects.length < count) {
    rects.sort((a, b) => b.w * b.h - a.w * a.h);
    const q = rects.shift();
    const t = 0.34 + r() * 0.32;
    if (q.w > q.h * (0.85 + r() * 0.4)) rects.push({ x: q.x, y: q.y, w: q.w * t, h: q.h }, { x: q.x + q.w * t, y: q.y, w: q.w * (1 - t), h: q.h });
    else rects.push({ x: q.x, y: q.y, w: q.w, h: q.h * t }, { x: q.x, y: q.y + q.h * t, w: q.w, h: q.h * (1 - t) });
  }
  return rects;
}

/** The patch field: cloth rectangles, a cream seam between them, a running stitch along each patch's edge. `tones` = fill colours to draw from. */
export function patchField({ w, h, count, seed, tones, seam = 5, stitch = true, opacity = 1 }) {
  const r = rng(`${seed}:c`);
  const rects = patchLayout(w, h, count, seed);
  const fills = rects.map((_, i) => tones[(i + Math.floor(r() * tones.length)) % tones.length]);
  return `<rect width="${w}" height="${h}" fill="${PALETTE.cotton}"/>` + rects.map((q, i) => {
    const x = q.x + seam / 2, y = q.y + seam / 2, pw = q.w - seam, ph = q.h - seam;
    const s = 5;
    return `<rect x="${x.toFixed(1)}" y="${y.toFixed(1)}" width="${pw.toFixed(1)}" height="${ph.toFixed(1)}" fill="${fills[i]}" fill-opacity="${opacity}"/>`
      + (stitch && pw > 24 && ph > 24 ? `<rect x="${(x + s).toFixed(1)}" y="${(y + s).toFixed(1)}" width="${(pw - 2 * s).toFixed(1)}" height="${(ph - 2 * s).toFixed(1)}" fill="none" stroke="${PALETTE.cotton}" stroke-opacity=".55" stroke-width="1.2" stroke-dasharray="5 4"/>` : '');
  }).join('');
}

const mix = (tone) => [tone, PALETTE.undyed, PALETTE.indigoLight, tone, PALETTE.cottonDeep];
const plate = (x, y, w, h) => `<rect x="${x}" y="${y}" width="${w}" height="${h}" fill="${PALETTE.cotton}"/><rect x="${x + 4}" y="${y + 4}" width="${w - 8}" height="${h - 8}" fill="none" stroke="${PALETTE.ink}" stroke-opacity=".35" stroke-width="1"/>`;
function fit(text, maxChars, base) { const n = [...text].length; return n <= maxChars ? base : Math.max(base * 0.55, base * (maxChars / n)); }

/** 720×540 recipe placeholder: patch field in the region's dye, a cream label plate with the Korean title and the region. */
export function recipeSvg({ title_ko, region, regionLabel }, w = 720, h = 540) {
  const tone = REGION_TONE[region] ?? PALETTE.indigo;
  const fs = fit(title_ko, 7, 54);
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}" viewBox="0 0 ${w} ${h}">
${patchField({ w, h, count: 7, seed: title_ko, tones: mix(tone) })}
${plate(36, h - 164, w * 0.62, 128)}
<text x="58" y="${h - 96}" font-family="${SERIF_KO}" font-weight="700" font-size="${fs}" fill="${PALETTE.ink}">${esc(title_ko)}</text>
<text x="58" y="${h - 58}" font-family="${SANS_JA}" font-size="20" letter-spacing="2" fill="${PALETTE.inkSoft}">${esc(regionLabel ?? '')}</text>
</svg>`;
}

/** 192×192 ingredient thumbnail: patches in the category's dye, a cream plate with the Korean name and the romaja. */
export function ingredientSvg({ label_ko, romaja, category, canonical }, size = 192) {
  const tone = CATEGORY_TONE[category] ?? PALETTE.ongi;
  const fs = fit(label_ko, 4, 36);
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${size}" height="${size}" viewBox="0 0 ${size} ${size}">
${patchField({ w: size, h: size, count: 5, seed: canonical ?? label_ko, tones: mix(tone), seam: 4 })}
${plate(14, size - 96, size - 28, 80)}
<text x="${size / 2}" y="${size - 54}" text-anchor="middle" font-family="${SERIF_KO}" font-weight="700" font-size="${fs}" fill="${PALETTE.ink}">${esc(label_ko)}</text>
<text x="${size / 2}" y="${size - 28}" text-anchor="middle" font-family="${SANS_KO}" font-size="12" fill="${PALETTE.inkSoft}">${esc(romaja)}</text>
</svg>`;
}

/** Category fallback (ingredient category, recipe course, or the generic recipe card). */
export function fallbackSvg({ key, label, kind }, w, h) {
  const tone = CATEGORY_TONE[key] ?? PALETTE.indigo;
  const big = kind !== 'ingredient';
  const fs = big ? fit(label, 10, 30) : fit(label, 6, 17);
  const ph = big ? 96 : 52;
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}" viewBox="0 0 ${w} ${h}">
${patchField({ w, h, count: big ? 8 : 5, seed: `fb-${key}`, tones: mix(tone), seam: big ? 6 : 4 })}
${plate(big ? 36 : 12, h - ph - (big ? 36 : 12), w - (big ? 72 : 24), ph)}
<text x="${w / 2}" y="${h - (big ? 36 + ph / 2 - 10 : 12 + ph / 2 - 6)}" text-anchor="middle" font-family="${SANS_JA}" font-weight="600" font-size="${fs}" fill="${PALETTE.ink}">${esc(label)}</text>
</svg>`;
}
