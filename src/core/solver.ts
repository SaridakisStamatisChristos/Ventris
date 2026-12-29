import { gather, unite, wordKey, type Crib, type Evidence } from './evidence';
import { digitsOf, type Named, type PublicDig, type SignId, type Syllable } from './types';

/**
 * A certifier for digs. It sees a PublicDig and nothing else, never guesses, and only removes a
 * possibility when keeping it would contradict the tablets. If it ends with one syllable per sign,
 * the dig has exactly one decipherment and a person can reach it by reasoning.
 */
export interface CribStep {
  readonly crib: Crib;
  readonly match: Named;
  readonly round: number;
}
export interface Solution {
  readonly solved: boolean;
  readonly signs: ReadonlyMap<SignId, Syllable>;
  readonly steps: readonly CribStep[];
  readonly rounds: number;
  /** How many words can be matched to a name by shape alone, before any grid work. */
  readonly openings: number;
  readonly evidence: Evidence;
}

class Contradiction extends Error {}

class Domains {
  readonly rows: number; // consonants + the bare-vowel row, stored last
  private readonly mask: Map<SignId, Uint8Array> = new Map(); // per sign: vowel bitmask for each row
  changed = false;

  constructor(signs: Iterable<SignId>, private readonly nc: number, nv: number) {
    this.rows = nc + 1;
    for (const s of signs) this.mask.set(s, new Uint8Array(this.rows).fill((1 << nv) - 1));
  }

  private row(c: number) { return c < 0 ? this.nc : c; }
  of(s: SignId): Uint8Array { return this.mask.get(s)!; }
  has(s: SignId, x: Syllable): boolean {
    const m = this.mask.get(s)![this.row(x.c)]!;
    return x.v < 0 ? m !== 0 : (m & (1 << x.v)) !== 0;
  }

  restrict(s: SignId, allowed: (row: number) => number): void {
    const m = this.mask.get(s)!;
    let any = 0;
    for (let r = 0; r < m.length; r++) {
      const next = m[r]! & allowed(r);
      if (next !== m[r]) { m[r] = next; this.changed = true; }
      any |= next;
    }
    if (!any) throw new Contradiction(`sign ${s} has no reading left`);
  }

  rowSet(s: SignId): number { return this.of(s).reduce((acc, m, r) => (m ? acc | (1 << r) : acc), 0); }
  colSet(s: SignId): number { return this.of(s).reduce((acc, m) => acc | m, 0); }

  single(s: SignId): { row: number; bit: number } | null {
    const m = this.of(s);
    let found: { row: number; bit: number } | null = null;
    for (let r = 0; r < m.length; r++) {
      const x = m[r]!;
      if (!x) continue;
      if (found || x & (x - 1)) return null;
      found = { row: r, bit: x };
    }
    return found;
  }

  syllable(s: SignId): Syllable | null {
    const one = this.single(s);
    return one && { c: one.row === this.nc ? -1 : one.row, v: Math.log2(one.bit) };
  }

  maskOf(xs: Iterable<Syllable>): Uint8Array {
    const m = new Uint8Array(this.rows);
    for (const x of xs) m[this.row(x.c)]! |= x.v < 0 ? 0xff : 1 << x.v;
    return m;
  }
}

/** Could this word spell this name, looking only at length and repeated signs? */
export function shapeFits(word: readonly SignId[], name: readonly Syllable[]): boolean {
  if (word.length !== name.length) return false;
  for (let i = 0; i < word.length; i++) {
    for (let j = i + 1; j < word.length; j++) {
      const a = name[i]!, b = name[j]!;
      const known = a.v >= 0 && b.v >= 0;
      if (word[i] === word[j]) {
        if (a.c !== b.c || (known && a.v !== b.v)) return false;
      } else if (known && a.c === b.c && a.v === b.v) return false;
    }
  }
  return true;
}

const isSingle = (bits: number) => bits !== 0 && (bits & (bits - 1)) === 0;

export function solve(d: PublicDig): Solution {
  const ev = gather(d);
  const dom = new Domains(ev.seen, d.sounds.consonants.length, d.sounds.vowels.length);
  const rowGroups = unite(ev.rows.map((g) => g.signs));
  const colGroups = unite(ev.cols.map((g) => g.signs));
  const pools = { town: d.towns, gloss: d.glossary };
  const cands = new Map<Crib, Named[]>(
    ev.cribs.map((c) => [c, pools[c.pool].filter((n) => shapeFits(c.word, n.syllables))]),
  );
  const openings = [...cands.values()].filter((c) => c.length === 1).length;
  const steps: CribStep[] = [];
  const done = new Set<Crib>();
  let rounds = 0;

  for (const s of ev.medial) dom.restrict(s, (r) => (r === dom.rows - 1 ? 0 : 0xff));

  do {
    dom.changed = false;
    rounds++;

    for (const group of rowGroups) {
      const rows = group.reduce((acc, s) => acc & dom.rowSet(s), -1);
      for (const s of group) {
        dom.restrict(s, (r) => (rows & (1 << r) ? 0xff : 0));
        const v = dom.colSet(s);
        if (isSingle(v)) for (const t of group) if (t !== s) dom.restrict(t, () => ~v & 0xff);
      }
    }
    for (const group of colGroups) {
      const cols = group.reduce((acc, s) => acc & dom.colSet(s), -1);
      for (const s of group) {
        dom.restrict(s, () => cols & 0xff);
        const rs = dom.rowSet(s);
        if (isSingle(rs)) for (const t of group) if (t !== s) dom.restrict(t, (r) => (rs & (1 << r) ? 0 : 0xff));
      }
    }
    // One sign per cell of the grid.
    for (const s of ev.seen) {
      const one = dom.single(s);
      if (one) for (const t of ev.seen) if (t !== s) dom.restrict(t, (r) => (r === one.row ? ~one.bit & 0xff : 0xff));
    }

    for (const crib of ev.cribs) {
      const before = cands.get(crib)!;
      const taken = new Set(
        ev.cribs
          .filter((o) => o !== crib && o.pool === crib.pool && cands.get(o)!.length === 1)
          .map((o) => cands.get(o)![0]!.id),
      );
      const after = before.filter(
        (n) => !taken.has(n.id) && n.syllables.every((x, i) => dom.has(crib.word[i]!, x)),
      );
      if (!after.length) throw new Contradiction(`word ${wordKey(crib.word)} fits nothing`);
      if (after.length < before.length) { cands.set(crib, after); dom.changed = true; }
      crib.word.forEach((s, i) => {
        const m = dom.maskOf(after.map((n) => n.syllables[i]!));
        dom.restrict(s, (r) => m[r]!);
      });
      if (after.length === 1 && !done.has(crib)) {
        done.add(crib);
        steps.push({ crib, match: after[0]!, round: rounds });
        dom.changed = true;
      }
    }
  } while (dom.changed);

  const signs = new Map<SignId, Syllable>();
  for (const s of ev.seen) {
    const x = dom.syllable(s);
    if (x) signs.set(s, x);
  }
  return { solved: signs.size === ev.seen.size && done.size === ev.cribs.length, signs, steps, rounds, openings, evidence: ev };
}

/** Every base from 2 to 20 in which the highest digit is legal and each total adds up. */
export function possibleBases(d: PublicDig): number[] {
  const digits = (n: number) => digitsOf(n, d.base);
  const all = d.tablets.flatMap((t) => t.lines.flat().flatMap((e) => (e.count === null ? [] : [digits(e.count)])));
  const top = Math.max(...all.flat());
  const sums = d.tablets.filter((t) => t.summed).map((t) => t.lines.flat().flatMap((e) => (e.count === null ? [] : [digits(e.count)])));
  const out: number[] = [];
  for (let b = Math.max(2, top + 1); b <= 20; b++) {
    const value = (x: readonly number[]) => x[0]! * b * b + x[1]! * b + x[2]!;
    if (sums.every((xs) => xs.slice(0, -1).reduce((a, x) => a + value(x), 0) === value(xs[xs.length - 1]!))) out.push(b);
  }
  return out;
}
