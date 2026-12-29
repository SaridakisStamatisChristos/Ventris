import { digitsOf, intact, spell, type Named, type Picture, type PublicDig, type SignId, type Syllable } from './types';
import { entriesOf, quantityOf, wordKey } from './evidence';

/**
 * The player's working hypothesis: a Ventris grid whose rows (consonants) and columns (vowels)
 * may stay nameless for as long as the player likes. Every operation is pure.
 */
export interface Notebook {
  /** sign → [row, column]. The last row is reserved for bare vowels. */
  readonly cells: ReadonlyMap<SignId, readonly [number, number]>;
  /** Sounds learned from a name before their row or column is identified. Never overlaps `cells`. */
  readonly pins: ReadonlyMap<SignId, Syllable>;
  readonly rowNames: readonly (number | null)[];
  readonly colNames: readonly (number | null)[];
  readonly base: number | null;
}
export type Move =
  | { readonly ok: true; readonly next: Notebook }
  | { readonly ok: false; readonly why: string; readonly sign?: SignId };

export const emptyNotebook = (d: PublicDig): Notebook => ({
  cells: new Map(),
  pins: new Map(),
  rowNames: [...d.sounds.consonants.map(() => null), -1],
  colNames: d.sounds.vowels.map(() => null),
  base: null,
});

export const signAt = (n: Notebook, r: number, c: number): SignId | null => {
  for (const [s, [a, b]] of n.cells) if (a === r && b === c) return s;
  return null;
};
export const vowelRow = (n: Notebook): number => n.rowNames.length - 1;

export function place(n: Notebook, s: SignId, r: number, c: number): Notebook {
  const cells = new Map(n.cells);
  const from = cells.get(s);
  const there = signAt(n, r, c);
  if (there !== null && there !== s) {
    // Trade places if the sign came from the grid; otherwise the old one goes back to the tray.
    if (from) cells.set(there, from);
    else cells.delete(there);
  }
  cells.set(s, [r, c]);
  const pin = n.pins.get(s);
  if (!pin) return { ...n, cells };
  // A sign that already has a sound brings it along to a nameless row or column.
  const pins = new Map(n.pins);
  pins.delete(s);
  let next: Notebook = { ...n, cells, pins };
  if (next.rowNames[r] === null && pin.c >= 0 && !next.rowNames.includes(pin.c)) next = { ...next, ...withName(next, 'row', r, pin.c) };
  if (next.colNames[c] === null && !next.colNames.includes(pin.v)) next = { ...next, ...withName(next, 'col', c, pin.v) };
  return next;
}

export function lift(n: Notebook, s: SignId): Notebook {
  const cells = new Map(n.cells);
  cells.delete(s);
  const pins = new Map(n.pins);
  pins.delete(s);
  return { ...n, cells, pins };
}

/** Move pinned signs into the grid wherever their row and column can now be told. */
function settle(d: PublicDig, n: Notebook): Move {
  let cur = n;
  for (const [s, x] of n.pins) {
    const spot: number[] = [];
    let trial = cur;
    for (const axis of ['row', 'col'] as const) {
      const want = axis === 'row' ? x.c : x.v;
      let i = nameList(trial, axis).indexOf(want);
      if (i < 0) {
        const used = new Set([...trial.cells.values()].map((v) => v[axis === 'row' ? 0 : 1]));
        i = nameList(trial, axis).findIndex((v, k) => v === null && !used.has(k));
        if (i < 0) break;
        trial = { ...trial, ...withName(trial, axis, i, want) };
      }
      spot.push(i);
    }
    if (spot.length < 2) continue;
    const there = signAt(trial, spot[0]!, spot[1]!);
    if (there !== null) return { ok: false, sign: there, why: `The cell for ${say(d, x)} already holds a different sign.` };
    cur = place(trial, s, spot[0]!, spot[1]!);
  }
  return { ok: true, next: cur };
}

type Axis = 'row' | 'col';
const nameList = (n: Notebook, axis: Axis) => (axis === 'row' ? n.rowNames : n.colNames);

export function rename(d: PublicDig, n: Notebook, axis: Axis, index: number, to: number | null): Move {
  const names = nameList(n, axis);
  if (to !== null) {
    const twin = names.findIndex((x, i) => x === to && i !== index);
    if (twin >= 0) return merge(d, { ...n, ...withName(n, axis, index, to) }, axis, index, twin);
  }
  return settle(d, { ...n, ...withName(n, axis, index, to) });
}

function withName(n: Notebook, axis: Axis, index: number, to: number | null) {
  const names = nameList(n, axis).slice();
  names[index] = to;
  return axis === 'row' ? { rowNames: names } : { colNames: names };
}

const letter = (d: PublicDig, axis: Axis, i: number) => (axis === 'row' ? d.sounds.consonants : d.sounds.vowels)[i]!;

/** Pour one row or column into another, when no cell would have to hold two signs. */
export function merge(d: PublicDig, n: Notebook, axis: Axis, from: number, into: number): Move {
  const a = nameList(n, axis)[from] ?? null, b = nameList(n, axis)[into] ?? null;
  if (a !== null && b !== null && a !== b) {
    return { ok: false, why: `One is named ${letter(d, axis, a)} and the other ${letter(d, axis, b)}, so they cannot be the same ${axis === 'row' ? 'row' : 'column'}.` };
  }
  const cells = new Map(n.cells);
  for (const [s, [r, c]] of n.cells) {
    if ((axis === 'row' ? r : c) !== from) continue;
    const to: [number, number] = axis === 'row' ? [into, c] : [r, into];
    if (signAt(n, to[0], to[1]) !== null) {
      return { ok: false, sign: s, why: `Two different signs would share one cell${a !== null ? ` once both ${axis === 'row' ? 'rows' : 'columns'} are ${letter(d, axis, a)}` : ''}.` };
    }
    cells.set(s, to);
  }
  let next: Notebook = { ...n, cells };
  next = { ...next, ...withName(next, axis, into, a ?? b) };
  next = { ...next, ...withName(next, axis, from, null) };
  return settle(d, next);
}

const count = (n: number, one: string) => `${n} ${one}${n === 1 ? '' : 's'}`;

/**
 * Suppose this word spells this name. Names every row and column the word touches, adds signs that
 * were not placed yet, and refuses, with the reason, if the grid says it cannot be.
 */
export function suppose(d: PublicDig, n: Notebook, word: readonly SignId[], name: Named): Move {
  const syls = name.syllables;
  if (word.length !== syls.length) {
    return { ok: false, why: `The word has ${count(word.length, 'sign')}, but ${name.label} has ${count(syls.length, 'syllable')}.` };
  }
  for (let i = 0; i < word.length; i++) for (let j = i + 1; j < word.length; j++) {
    const a = syls[i]!, b = syls[j]!;
    if (word[i] === word[j] && (a.c !== b.c || (a.v >= 0 && b.v >= 0 && a.v !== b.v))) {
      return { ok: false, sign: word[i]!, why: `Signs ${i + 1} and ${j + 1} are the same, but ${say(d, a)} and ${say(d, b)} are not.` };
    }
    if (word[i] !== word[j] && a.c === b.c && a.v === b.v && a.v >= 0) {
      return { ok: false, sign: word[i]!, why: `${name.label} repeats ${say(d, a)}, but signs ${i + 1} and ${j + 1} differ.` };
    }
  }
  let cur = n;
  const pairs = word.map((s, i) => [s, syls[i]!] as const);

  // Signs already in the grid give their row and column a name.
  for (const [s, x] of pairs) {
    for (const axis of ['row', 'col'] as const) {
      const at = cur.cells.get(s);
      if (!at) continue;
      const want = axis === 'row' ? x.c : x.v;
      if (axis === 'col' && want < 0) continue;
      const index = axis === 'row' ? at[0] : at[1];
      const has = nameList(cur, axis)[index] ?? null;
      if (has === want) continue;
      if (axis === 'row' && (want < 0 || has === -1)) {
        return { ok: false, sign: s, why: want < 0 ? `${say(d, x)} is a bare vowel, but that sign sits in a consonant row.` : `${say(d, x)} starts with a consonant, but that sign sits in the bare-vowel row.` };
      }
      if (has !== null) {
        return { ok: false, sign: s, why: `${say(d, x)} needs ${letter(d, axis, want)}, but that sign's ${axis === 'row' ? 'row' : 'column'} is already ${letter(d, axis, has)}.` };
      }
      const move = rename(d, cur, axis, index, want);
      if (!move.ok) return { ...move, sign: move.sign ?? s };
      cur = move.next;
    }
  }
  // The rest take their sound from the name, and a cell as soon as one can be told.
  const pins = new Map(cur.pins);
  for (const [s, x] of pairs) {
    if (cur.cells.has(s)) continue;
    const has = pins.get(s);
    if (has && (has.c !== x.c || (x.v >= 0 && has.v !== x.v))) {
      return { ok: false, sign: s, why: `That sign is already read ${say(d, has)}, not ${say(d, x)}.` };
    }
    if (has || x.v < 0) continue;
    const rival = [...pins].find(([, y]) => y.c === x.c && y.v === x.v);
    if (rival) return { ok: false, sign: rival[0], why: `A different sign is already read ${say(d, x)}.` };
    pins.set(s, x);
  }
  return settle(d, { ...cur, pins });
}

const say = (d: PublicDig, x: Syllable) => (x.v < 0 ? `${d.sounds.consonants[x.c]}‑` : spell(d.sounds, [x]));

export interface Reading { readonly c: number | null; readonly v: number | null }
export function readSign(n: Notebook, s: SignId): Reading | null {
  const at = n.cells.get(s);
  return at ? { c: n.rowNames[at[0]] ?? null, v: n.colNames[at[1]] ?? null } : n.pins.get(s) ?? null;
}
export const isRead = (n: Notebook, s: SignId): boolean => {
  const r = readSign(n, s);
  return !!r && r.c !== null && r.v !== null;
};

export function soundOf(d: PublicDig, n: Notebook, s: SignId): string {
  const r = readSign(n, s);
  if (!r) return '';
  const c = r.c === null ? '?' : r.c < 0 ? '' : d.sounds.consonants[r.c]!;
  const v = r.v === null ? '?' : d.sounds.vowels[r.v]!;
  return c + v === '??' ? '' : c + v;
}

export function matches(n: Notebook, word: readonly SignId[], name: Named): boolean {
  return word.length === name.syllables.length && word.every((s, i) => {
    const r = readSign(n, s), x = name.syllables[i]!;
    return !!r && r.c === x.c && r.v !== null && (x.v < 0 || r.v === x.v);
  });
}

/** Look a fully read word up in the names and the glossary. */
export function lookUp(d: PublicDig, n: Notebook, word: readonly SignId[], pool: 'town' | 'gloss' | 'any'): Named | null {
  const list = pool === 'town' ? d.towns : pool === 'gloss' ? d.glossary : [...d.glossary, ...d.towns];
  return list.find((x) => matches(n, word, x)) ?? null;
}

export const PICTURE_NAMES: Readonly<Record<Picture, string>> = {
  town: 'walled town', man: 'man', woman: 'woman', sheep: 'sheep', ox: 'ox', grain: 'grain', wine: 'wine jar',
  oil: 'oil flask', wheel: 'wheel', tripod: 'tripod', cloth: 'cloth', sword: 'sword', fish: 'fish', fig: 'fig tree', axe: 'double axe',
};

/** Words whose meaning is plain because a picture stands beside them somewhere. */
export function pictured(d: PublicDig): Map<string, { picture: Picture; many: boolean }> {
  const out = new Map<string, { picture: Picture; many: boolean }>();
  for (const e of entriesOf(d)) {
    if (e.picture && e.picture !== 'town' && intact(e)) out.set(wordKey(e.signs), { picture: e.picture, many: quantityOf(e) === 'many' });
  }
  return out;
}

export const valueIn = (n: number, trueBase: number, base: number): number => {
  const [a, b, c] = digitsOf(n, trueBase);
  return a * base * base + b * base + c;
};

// ---- saving ----
export interface Saved { cells: [SignId, number, number][]; pins: [SignId, number, number][]; rows: (number | null)[]; cols: (number | null)[]; base: number | null }
export const pack = (n: Notebook): Saved => ({
  cells: [...n.cells].map(([s, [r, c]]) => [s, r, c]), pins: [...n.pins].map(([s, x]) => [s, x.c, x.v]),
  rows: [...n.rowNames], cols: [...n.colNames], base: n.base,
});
export function unpack(d: PublicDig, x: unknown): Notebook | null {
  const s = x as Saved | null;
  const blank = emptyNotebook(d);
  if (!s || !Array.isArray(s.cells) || !Array.isArray(s.rows) || !Array.isArray(s.cols)) return null;
  if (!Array.isArray(s.pins)) return null;
  if (s.rows.length !== blank.rowNames.length || s.cols.length !== blank.colNames.length) return null;
  const isName = (v: unknown, lim: number) => v === null || (Number.isInteger(v) && (v as number) >= 0 && (v as number) < lim);
  if (!s.rows.slice(0, -1).every((v) => isName(v, blank.rowNames.length - 1)) || !s.cols.every((v) => isName(v, blank.colNames.length))) return null;
  const cells = new Map<SignId, [number, number]>();
  const taken = new Set<string>();
  for (const [id, r, c] of s.cells) {
    if (![id, r, c].every(Number.isInteger) || id < 0 || id >= d.signCount || r < 0 || r >= s.rows.length || c < 0 || c >= s.cols.length) return null;
    if (taken.has(`${r},${c}`)) return null;
    taken.add(`${r},${c}`);
    cells.set(id, [r, c]);
  }
  const pins = new Map<SignId, Syllable>();
  for (const [id, c, v] of s.pins) {
    if (![id, c, v].every(Number.isInteger) || id < 0 || id >= d.signCount || cells.has(id) || c < -1 || c >= blank.rowNames.length - 1 || v < 0 || v >= blank.colNames.length) return null;
    pins.set(id, { c, v });
  }
  return { cells, pins, rowNames: [...s.rows.slice(0, -1), -1], colNames: [...s.cols], base: Number.isInteger(s.base) ? s.base : null };
}
