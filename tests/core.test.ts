import { describe, expect, it } from 'vitest';
import { excavate, TIERS } from '../src/core/dig';
import { gather, wordKey } from '../src/core/evidence';
import { inventScript, printOf, unlikeness } from '../src/core/glyphs';
import { nextHint } from '../src/core/hints';
import { emptyNotebook, isRead, lookUp, matches, merge, pack, pictured, place, rename, signAt, suppose, unpack, valueIn, type Notebook } from '../src/core/notebook';
import { Rng } from '../src/core/rng';
import { possibleBases, solve } from '../src/core/solver';
import type { Dig, Tier } from '../src/core/types';

const TIER_LIST: Tier[] = [1, 2, 3];
const SEEDS = Array.from({ length: 60 }, (_, i) => `t-${i}`);
const digs = new Map<string, Dig>();
const dig = (seed: string, tier: Tier): Dig => {
  const k = `${tier}/${seed}`;
  if (!digs.has(k)) digs.set(k, excavate(seed, tier));
  return digs.get(k)!;
};

function hash(x: unknown): string {
  let h = 2166136261;
  for (const ch of JSON.stringify(x)) h = Math.imul(h ^ ch.charCodeAt(0), 16777619);
  return (h >>> 0).toString(16);
}

describe('rng', () => {
  it('repeats itself and stays in range', () => {
    const a = new Rng('x'), b = new Rng('x');
    for (let i = 0; i < 1000; i++) {
      const v = a.int(7);
      expect(v).toBe(b.int(7));
      expect(v >= 0 && v < 7).toBe(true);
    }
  });
});

describe.each(TIER_LIST)('tier %i digs', (tier) => {
  it('are the same every time', () => {
    expect(excavate('same', tier)).toEqual(excavate('same', tier));
    // Old links must keep working. If this changes on purpose, bump EDITION.
    expect(hash(excavate('golden', tier))).toMatchSnapshot();
  });

  it('are cracked by the engine, which finds the true sounds from public evidence alone', () => {
    for (const s of SEEDS) {
      const { truth, attempts: _, ...pub } = dig(s, tier);
      const sol = solve(pub);
      expect(sol.solved, s).toBe(true);
      expect(sol.signs.size).toBe(pub.signCount);
      for (const [id, x] of sol.signs) expect(x).toEqual(truth.signs[id]);
      expect(possibleBases(pub)).toEqual([pub.base]);
    }
  });

  it('never rest on a clue that is false', () => {
    for (const s of SEEDS) {
      const d = dig(s, tier);
      const ev = gather(d);
      for (const g of ev.rows) expect(new Set(g.signs.map((x) => d.truth.signs[x]!.c)).size).toBe(1);
      for (const g of ev.cols) expect(new Set(g.signs.map((x) => d.truth.signs[x]!.v)).size).toBe(1);
      for (const x of ev.medial) expect(d.truth.signs[x]!.c).toBeGreaterThanOrEqual(0);
      for (const t of d.tablets.filter((q) => q.summed)) {
        const xs = t.lines.flat().flatMap((e) => (e.count === null ? [] : [e.count]));
        expect(xs.slice(0, -1).reduce((a, b) => a + b, 0)).toBe(xs.at(-1));
      }
    }
  });

  it('can be finished by following hints, and the letter then reads', () => {
    for (const s of SEEDS) {
      const d = dig(s, tier);
      let n = emptyNotebook(d);
      let guard = 0;
      for (;;) {
        const h = nextHint(d, n);
        if (h.kind === 'letter') break;
        expect(h.kind, `${s}: ${h.text}`).not.toBe('mistake');
        const after = h.apply!(n);
        expect(after, `${s}: ${h.text}`).not.toBeNull();
        n = after!;
        if (++guard > 150) throw new Error(`hints loop on ${s}: ${h.kind} ${h.text}`);
      }
      const pics = pictured(d);
      for (const w of d.truth.letter.flat()) {
        expect(w.signs.every((x) => isRead(n, x))).toBe(true);
        expect(pics.has(wordKey(w.signs)) || lookUp(d, n, w.signs, 'any') !== null, `${s}: ${w.gloss}`).toBe(true);
      }
    }
  });

  it('recover from a muddled grid', () => {
    for (const s of SEEDS.slice(0, 25)) {
      const d = dig(s, tier);
      const r = new Rng(`muddle/${s}/${tier}`);
      let n: Notebook = emptyNotebook(d);
      for (let i = 0; i < 12; i++) n = place(n, r.int(d.signCount), r.int(n.rowNames.length), r.int(n.colNames.length));
      n = { ...n, rowNames: n.rowNames.map((v, i) => (v === -1 ? -1 : i % 2 ? (i * 2) % (n.rowNames.length - 1) : null)), base: 7 };
      let guard = 0;
      for (;;) {
        const h = nextHint(d, n);
        if (h.kind === 'letter') break;
        const after = h.apply!(n);
        expect(after, `${s}: ${h.kind} ${h.text}`).not.toBeNull();
        n = after!;
        if (++guard > 250) throw new Error(`stuck on ${s}: ${h.kind} ${h.text}`);
      }
    }
  });

  it('have words that cannot be mistaken for each other', () => {
    for (const s of SEEDS) {
      const d = dig(s, tier);
      const shown = [...d.towns, ...d.glossary].map((x) => JSON.stringify(x.syllables));
      expect(new Set(shown).size).toBe(shown.length);
      expect(d.glossary.length).toBeGreaterThanOrEqual(TIERS[tier].glossary);
    }
  });
});

describe('notebook', () => {
  const d = dig('t-1', 2);
  const blank = emptyNotebook(d);

  it('swaps signs inside the grid and evicts from the tray', () => {
    let n = place(place(blank, 0, 0, 0), 1, 1, 1);
    n = place(n, 0, 1, 1);
    expect(signAt(n, 1, 1)).toBe(0);
    expect(signAt(n, 0, 0)).toBe(1);
    n = place(n, 2, 1, 1);
    expect(n.cells.has(0)).toBe(false);
  });

  it('merges rows, and refuses when two signs would share a cell', () => {
    const n = place(place(blank, 0, 0, 0), 1, 1, 1);
    const m = merge(d, n, 'row', 0, 1);
    expect(m.ok && m.next.cells.get(0)).toEqual([1, 0]);
    expect(merge(d, place(n, 1, 1, 0), 'row', 0, 1).ok).toBe(false);
  });

  it('pours a row into the one that already has its name', () => {
    const named = rename(d, place(place(blank, 0, 0, 0), 1, 1, 1), 'row', 1, 3);
    const m = named.ok ? rename(d, named.next, 'row', 0, 3) : named;
    expect(m.ok && m.next.cells.get(0)).toEqual([1, 0]);
    expect(m.ok && m.next.rowNames.filter((x) => x === 3).length).toBe(1);
  });

  it('accepts a true name, refuses names of the wrong shape, and never edits its input', () => {
    const t = dig('t-1', 1);
    const crib = solve(t).steps.find((s) => s.crib.pool === 'town')!;
    const zero = emptyNotebook(t);
    const m = suppose(t, zero, crib.crib.word, crib.match);
    expect(m.ok && matches(m.next, crib.crib.word, crib.match)).toBe(true);
    expect(zero.cells.size).toBe(0);
    const longer = t.towns.find((x) => x.syllables.length !== crib.crib.word.length);
    if (longer) expect(suppose(t, zero, crib.crib.word, longer).ok).toBe(false);
  });

  it('survives saving, and rejects damaged saves', () => {
    const n = place(blank, 4, 2, 1);
    expect(unpack(d, JSON.parse(JSON.stringify(pack(n))))).toEqual(n);
    for (const bad of [null, {}, { cells: [[0, 99, 0]], pins: [], rows: pack(n).rows, cols: pack(n).cols }, { cells: [[0, 0, 0], [1, 0, 0]], pins: [], rows: pack(n).rows, cols: pack(n).cols }]) {
      expect(unpack(d, bad)).toBeNull();
    }
  });

  it('reads numbers in whatever base is proposed', () => {
    expect(valueIn(27, 6, 6)).toBe(27);
    expect(valueIn(27, 6, 10)).toBe(43);
  });
});

describe('scripts', () => {
  it('draw signs that can be told apart', () => {
    for (const s of SEEDS) {
      const { glyphs } = inventScript(s, 48);
      expect(glyphs.length).toBe(48);
      const prints = glyphs.map(printOf);
      for (let i = 0; i < 48; i++) for (let j = 0; j < i; j++) expect(unlikeness(prints[i]!, prints[j]!)).toBeGreaterThan(4);
    }
  });
});
