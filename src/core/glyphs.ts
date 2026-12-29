import { Rng } from './rng';

/** Strokes in a 100 × 100 box. Shape carries no hint of sound, as in any real syllabary. */
export type Pt = readonly [number, number];
export type Stroke = readonly Pt[];
export type Hand = 'reed' | 'wedge' | 'brush';
export interface Script {
  readonly hand: Hand;
  readonly glyphs: readonly (readonly Stroke[])[];
}

const l = (...n: number[]): Stroke => {
  const out: Pt[] = [];
  for (let i = 0; i < n.length; i += 2) out.push([n[i]!, n[i + 1]!]);
  return out;
};
export function arc(cx: number, cy: number, rx: number, ry: number, from = 0, to = 360, steps = 18): Stroke {
  const out: Pt[] = [];
  for (let i = 0; i <= steps; i++) {
    const a = ((from + ((to - from) * i) / steps) * Math.PI) / 180;
    out.push([cx + rx * Math.cos(a), cy + ry * Math.sin(a)]);
  }
  return out;
}
const spiral = (cx: number, cy: number, r: number): Stroke =>
  Array.from({ length: 26 }, (_, i): Pt => {
    const t = i / 25;
    const a = t * Math.PI * 3.4 + 0.6;
    return [cx + Math.cos(a) * r * t, cy + Math.sin(a) * r * t];
  });

const RADICALS: readonly (readonly Stroke[])[] = [
  [l(50, 8, 50, 92)],
  [l(34, 10, 34, 90), l(66, 10, 66, 90)],
  [l(50, 8, 50, 92), l(16, 40, 84, 40)],
  [l(18, 14, 82, 86), l(82, 14, 18, 86)],
  [arc(50, 50, 32, 32)],
  [arc(50, 30, 24, 22), l(50, 52, 50, 92)],
  [l(50, 10, 86, 84, 14, 84, 50, 10)],
  [l(14, 16, 86, 16, 50, 90, 14, 16)],
  [l(20, 20, 80, 20, 80, 80, 20, 80, 20, 20)],
  [l(50, 8, 86, 50, 50, 92, 14, 50, 50, 8)],
  [l(14, 10, 50, 48, 86, 10), l(50, 48, 50, 92)],
  [l(50, 8, 50, 50), l(14, 90, 50, 50, 86, 90)],
  [l(14, 14, 86, 14), l(50, 14, 50, 92)],
  [l(22, 10, 22, 90), l(78, 10, 78, 90), l(22, 50, 78, 50)],
  [l(20, 12, 80, 12, 20, 88, 80, 88)],
  [l(14, 12, 14, 48, 86, 48, 86, 12), l(50, 12, 50, 92)],
  [l(50, 92, 50, 10), l(20, 40, 50, 10, 80, 40)],
  [l(18, 12, 82, 12, 18, 88, 82, 88, 18, 12)],
  [spiral(50, 48, 40)],
  [arc(50, 20, 34, 44, 0, 180), l(50, 64, 50, 94)],
  [arc(50, 80, 34, 46, 180, 360), l(16, 80, 84, 80)],
  [l(24, 10, 24, 90, 78, 90)],
  [l(78, 10, 24, 10, 24, 90), l(24, 48, 66, 48)],
  [arc(34, 50, 40, 40, -72, 72), l(46, 12, 46, 88)],
  [l(12, 30, 38, 78, 50, 40, 62, 78, 88, 30)],
  [l(50, 92, 50, 30), arc(32, 30, 18, 18, 0, -200), arc(68, 30, 18, 18, 180, 380)],
];

const box = (x: number, y: number): Stroke => l(x - 5, y, x + 5, y);
const MARKS: readonly (readonly Stroke[])[] = [
  [box(50, 50)],
  [box(10, 50), box(90, 50)],
  [l(28, 28, 72, 28)],
  [l(28, 70, 72, 70)],
  [l(16, 96, 84, 96)],
  [l(6, 24, 6, 76), l(94, 24, 94, 76)],
  [l(74, 0, 100, 28)],
  [l(0, 28, 26, 0)],
  [box(10, 88), box(90, 88)],
  [l(28, 40, 72, 40), l(28, 60, 72, 60)],
  [l(32, 4, 68, 4)],
  [l(50, 40, 50, 60), l(40, 50, 60, 50)],
  [box(12, 10), box(88, 10)],
  [l(72, 100, 100, 72)],
];

function resample(strokes: readonly Stroke[], gap = 6): Pt[] {
  const out: Pt[] = [];
  for (const s of strokes) for (let i = 1; i < s.length; i++) {
    const [x0, y0] = s[i - 1]!, [x1, y1] = s[i]!;
    const n = Math.max(1, Math.round(Math.hypot(x1 - x0, y1 - y0) / gap));
    for (let k = 0; k <= n; k++) out.push([x0 + ((x1 - x0) * k) / n, y0 + ((y1 - y0) * k) / n]);
  }
  return out;
}

/** Points along the strokes plus, on a coarse grid, the distance from everywhere to the nearest one. */
const CELLS = 27, STEP = 4;
const at = (x: number) => Math.min(CELLS - 1, Math.max(0, Math.round((x + 2) / STEP)));
interface Print { cells: number[]; field: Float32Array }
export function printOf(strokes: readonly Stroke[]): Print {
  const pts = resample(strokes);
  const field = new Float32Array(CELLS * CELLS);
  for (let gy = 0; gy < CELLS; gy++) for (let gx = 0; gx < CELLS; gx++) {
    const x = gx * STEP - 2, y = gy * STEP - 2;
    let best = Infinity;
    for (const [u, v] of pts) best = Math.min(best, (x - u) * (x - u) + (y - v) * (y - v));
    field[gy * CELLS + gx] = Math.sqrt(best);
  }
  return { cells: pts.map(([x, y]) => at(y) * CELLS + at(x)), field };
}

/** Mean distance of the worst-matched quarter, both ways, so one added stroke still counts. */
export function unlikeness(a: Print, b: Print): number {
  const far = (p: Print, q: Print) => {
    const ds = p.cells.map((c) => q.field[c]!).sort((m, n) => n - m);
    const k = Math.max(1, Math.ceil(ds.length / 4));
    let sum = 0;
    for (let i = 0; i < k; i++) sum += ds[i]!;
    return sum / k;
  };
  return Math.max(far(a, b), far(b, a));
}

export function inventScript(seed: string, count: number): Script {
  const r = new Rng(`script/${seed}`);
  const hand = r.pick(['reed', 'wedge', 'brush'] as const);
  // Wedges cannot turn, so that hand avoids curves. Each script keeps to its own small family of shapes.
  const straight = RADICALS.filter((g) => g.every((s) => s.length < 8));
  const family = r.shuffle(hand === 'wedge' ? straight : RADICALS).slice(0, Math.max(11, Math.ceil(count / 1.8)));
  const marks = r.shuffle(MARKS).slice(0, 9);
  const squeeze = r.range(82, 100) / 100;
  const slant = hand === 'wedge' ? 0 : r.range(-10, 10) / 100;

  const pool: Stroke[][] = [];
  for (const g of family) {
    pool.push([...g]);
    for (const m of marks) pool.push([...g, ...m]);
  }
  for (let i = 0; i < 60; i++) {
    const [a, b] = r.shuffle(marks);
    pool.push([...r.pick(family), ...a!, ...b!]);
  }
  const bare = pool.filter((g) => family.some((f) => f.length === g.length));
  const queue = [...r.shuffle(bare), ...r.shuffle(pool)];
  const prints = queue.map(printOf);
  const chosen: number[] = [];
  for (let gap = 21; chosen.length < count && gap > 4; gap -= 2) {
    for (let i = 0; i < queue.length && chosen.length < count; i++) {
      if (chosen.every((c) => unlikeness(prints[c]!, prints[i]!) >= gap)) chosen.push(i);
    }
  }
  if (chosen.length < count) throw new Error('script ran out of shapes');
  const shape = ([x, y]: Pt): Pt => [50 + (x - 50) * squeeze + (50 - y) * slant, y];
  return { hand, glyphs: r.shuffle(chosen).map((i) => queue[i]!.map((s) => s.map(shape))) };
}

const f = (n: number) => String(Math.round(n * 10) / 10);
const open = (s: Stroke) => 'M' + s.map(([x, y]) => `${f(x)} ${f(y)}`).join('L');

/** SVG path data plus whether to fill it or stroke it. */
export function draw(strokes: readonly Stroke[], hand: Hand): { d: string; fill: boolean } {
  if (hand === 'reed') return { d: strokes.map(open).join(''), fill: false };
  if (hand === 'wedge') {
    let d = '';
    for (const s of strokes) for (let i = 1; i < s.length; i++) {
      let [x0, y0] = s[i - 1]!, [x1, y1] = s[i]!;
      // A stylus lands at the top or the left and drags away.
      if (y0 > y1 + 1 || (Math.abs(y0 - y1) <= 1 && x0 > x1)) [x0, y0, x1, y1] = [x1, y1, x0, y0];
      const len = Math.hypot(x1 - x0, y1 - y0) || 1;
      const ux = (x1 - x0) / len, uy = (y1 - y0) / len;
      const w = Math.min(11, 5 + len * 0.16), h = Math.min(15, len * 0.9);
      const p = (a: number, b: number) => `${f(x0 + ux * a - uy * b)} ${f(y0 + uy * a + ux * b)}`;
      d += `M${p(-3, -w)}L${p(-3, w)}L${p(h, 2.6)}L${p(len + 2, 1.2)}L${p(len + 2, -1.2)}L${p(h, -2.6)}Z`;
    }
    return { d, fill: true };
  }
  // Brush: a flat nib held at 40 degrees, so direction decides thickness.
  const nx = 5.2 * Math.cos(-0.7), ny = 5.2 * Math.sin(-0.7), t = 1.7;
  let d = '';
  for (const s of strokes) for (let i = 1; i < s.length; i++) {
    const [x0, y0] = s[i - 1]!, [x1, y1] = s[i]!;
    const len = Math.hypot(x1 - x0, y1 - y0) || 1;
    const ux = ((x1 - x0) / len) * t, uy = ((y1 - y0) / len) * t;
    const quad = [[x0 - nx - ux, y0 - ny - uy], [x0 + nx - ux, y0 + ny - uy], [x1 + nx + ux, y1 + ny + uy], [x1 - nx + ux, y1 - ny + uy]];
    // Give every quad the same winding so overlaps do not cancel.
    const area = quad.reduce((a, [x, y], k) => { const q = quad[(k + 1) % 4]!; return a + x! * q[1]! - q[0]! * y!; }, 0);
    if (area < 0) quad.reverse();
    const cross = Math.abs(ux * ny - uy * nx);
    if (cross < 3.6) {
      // Along the nib the quad collapses to a hairline; thicken it.
      const px = -uy * 2.3, py = ux * 2.3;
      const q = [[x0 - px, y0 - py], [x1 - px, y1 - py], [x1 + px, y1 + py], [x0 + px, y0 + py]];
      const a2 = q.reduce((a, [x, y], k) => { const z = q[(k + 1) % 4]!; return a + x! * z[1]! - z[0]! * y!; }, 0);
      if (a2 < 0) q.reverse();
      d += 'M' + q.map((z) => `${f(z[0]!)} ${f(z[1]!)}`).join('L') + 'Z';
    }
    d += 'M' + quad.map((q) => `${f(q[0]!)} ${f(q[1]!)}`).join('L') + 'Z';
  }
  return { d, fill: true };
}
