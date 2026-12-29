import { draw, inventScript, type Stroke } from '../core/glyphs';
import { PICTURES } from '../core/pictures';
import { Rng } from '../core/rng';
import { digitsOf, type Dig, type Picture, type SignId } from '../core/types';
import { svg } from './dom';

/** Every sign and picture is defined once and referenced everywhere. */
export function buildSprite(d: Dig): SVGElement {
  const script = inventScript(`${d.tier}/${d.seed}`, d.signCount);
  const defs = svg('defs');
  const add = (id: string, strokes: readonly Stroke[], filledHand: boolean) => {
    const g = draw(strokes, filledHand ? script.hand : 'reed');
    const path = svg('path', g.fill
      ? { d: g.d, fill: 'currentColor' }
      : { d: g.d, fill: 'none', stroke: 'currentColor', 'stroke-width': filledHand ? 7.5 : 5.5, 'stroke-linecap': 'round', 'stroke-linejoin': 'round' });
    defs.append(svg('symbol', { id, viewBox: '-8 -8 116 116' }, path));
  };
  script.glyphs.forEach((g, i) => add(`s${i}`, g, true));
  for (const [k, g] of Object.entries(PICTURES)) add(`p-${k}`, g, false);
  return svg('svg', { width: 0, height: 0, 'aria-hidden': 'true', style: 'position:absolute' }, defs);
}

const use = (id: string, cls: string, incised: boolean) =>
  svg('svg', { class: cls, 'aria-hidden': 'true', viewBox: '0 0 100 100' },
    // Light catches the lower lip of a cut in clay.
    ...(incised ? [svg('use', { href: `#${id}`, class: 'lip', x: 2, y: 2.6, width: 100, height: 100 })] : []),
    svg('use', { href: `#${id}`, width: 100, height: 100 }));

export const signSvg = (s: SignId, incised = false) => use(`s${s}`, 'glyph', incised);
export const pictureSvg = (p: Picture, incised = false) => use(`p-${p}`, 'picture', incised);

/** Seeded marks for units, the base and its square. */
export function markPaths(d: Dig): [string, string, string] {
  const r = new Rng(`marks/${d.tier}/${d.seed}`);
  const second = r.pick(['M1 10H15', 'M8 3L14 10L8 17L2 10Z', 'M3 4L13 10L3 16', 'M8 4A6 6 0 1 1 7.9 4']);
  const third = r.pick(['M8 2A8 8 0 1 1 7.9 2M8 2V18M0 10H16', 'M1 3H15V17H1ZM1 3L15 17', 'M8 1L15 17H1ZM8 9V13', 'M1 3L15 17M15 3L1 17M8 2V18']);
  return ['M4 2V18', second, third];
}

export function numeral(n: number, base: number, marks: readonly string[], incised = true): SVGElement {
  const digits = digitsOf(n, base);
  const shapes: { d: string; x: number; y: number }[] = [];
  let x = 0;
  const rowsNeeded = Math.max(...digits.map((k) => (k > 6 ? 3 : k > 3 ? 2 : 1)));
  digits.forEach((k, i) => {
    if (!k) return;
    const step = i === 2 ? 8 : 19;
    const rows = k > 6 ? 3 : k > 3 ? 2 : 1;
    const per = Math.ceil(k / rows);
    const top = ((rowsNeeded - rows) * 21) / 2;
    for (let j = 0; j < k; j++) shapes.push({ d: marks[2 - i]!, x: x + (j % per) * step, y: top + Math.floor(j / per) * 21 });
    x += per * step + 5;
  });
  const w = Math.max(8, x - 5), ht = rowsNeeded * 21;
  const group = (cls: string, off: number) => svg('g', { class: cls, transform: `translate(${off} ${off})` },
    ...shapes.map((s) => svg('path', { d: s.d, transform: `translate(${s.x} ${s.y})` })));
  const scale = rowsNeeded === 1 ? 1.25 : rowsNeeded === 2 ? 0.95 : 0.78;
  return svg('svg', { class: 'numeral', viewBox: `-2 -1 ${w + 4} ${ht + 2}`, width: (w + 4) * scale, height: (ht + 2) * scale, 'aria-hidden': 'true' },
    ...(incised ? [group('lip', 0.9)] : []), group('cut', 0));
}

/** One tile of clay grain, drawn once. */
export function clayTexture(): string {
  const size = 192;
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = size;
  const ctx = canvas.getContext('2d');
  if (!ctx) return 'none';
  const r = new Rng('clay');
  const layer = (cells: number) => {
    const g = Array.from({ length: cells * cells }, () => r.int(1000) / 1000);
    return (x: number, y: number) => {
      const u = (x / size) * cells, v = (y / size) * cells;
      const i = Math.floor(u), j = Math.floor(v);
      const s = (t: number) => t * t * (3 - 2 * t);
      const a = s(u - i), b = s(v - j);
      const at = (p: number, q: number) => g[(q % cells) * cells + (p % cells)]!;
      return (at(i, j) * (1 - a) + at(i + 1, j) * a) * (1 - b) + (at(i, j + 1) * (1 - a) + at(i + 1, j + 1) * a) * b;
    };
  };
  const [big, mid, fine] = [layer(4), layer(14), layer(64)];
  const img = ctx.createImageData(size, size);
  for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) {
    const v = big!(x, y) * 0.5 + mid!(x, y) * 0.28 + fine!(x, y) * 0.22 - 0.5;
    const pit = r.int(1000) < 5 ? 0.25 : 0;
    const k = (y * size + x) * 4;
    const dark = v < 0 || pit > 0;
    img.data[k] = dark ? 28 : 255;
    img.data[k + 1] = dark ? 14 : 226;
    img.data[k + 2] = dark ? 6 : 190;
    img.data[k + 3] = Math.min(255, (Math.abs(v) * 0.75 + pit) * 255);
  }
  ctx.putImageData(img, 0, 0);
  return `url(${canvas.toDataURL()})`;
}
