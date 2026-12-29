import { gather, type EndingGroup } from './evidence';
import { isRead, lift, matches, merge, PICTURE_NAMES, readSign, rename, suppose, place, signAt, vowelRow, type Notebook } from './notebook';
import { solve } from './solver';
import { spell, type Dig, type SignId } from './types';

/** The next step a reasoner would take from where the player stands. */
export interface Hint {
  readonly kind: 'mistake' | 'numbers' | 'row' | 'column' | 'name' | 'sign' | 'letter';
  readonly text: string;
  readonly signs: readonly SignId[];
  readonly word?: readonly SignId[];
  /** Carry the step out. Absent when the step is only an observation. */
  readonly apply?: (n: Notebook) => Notebook | null;
}

function mistake(d: Dig, n: Notebook): Hint | null {
  const truth = (s: SignId) => d.truth.signs[s]!;
  for (const axis of ['row', 'col'] as const) {
    const names = axis === 'row' ? n.rowNames : n.colNames;
    const kind = axis === 'row' ? 'row' : 'column';
    for (let i = 0; i < names.length; i++) {
      const here = [...n.cells].filter(([, at]) => at[axis === 'row' ? 0 : 1] === i).map(([s]) => s);
      if (!here.length) continue;
      const part = (s: SignId) => (axis === 'row' ? truth(s).c : truth(s).v);
      const tally = new Map<number, SignId[]>();
      for (const s of here) tally.set(part(s), [...(tally.get(part(s)) ?? []), s]);
      const named = names[i] ?? null;
      const groups = [...tally].sort((a, b) => Number(b[0] === named) - Number(a[0] === named) || b[1].length - a[1].length);
      if (groups.length > 1) {
        const s = groups[groups.length - 1]![1][0]!;
        return { kind: 'mistake', signs: [s], text: `One sign does not belong in its ${kind}: the highlighted one. Take it out and look at the words it ends.`, apply: (x) => { const cells = new Map(x.cells); cells.delete(s); return { ...x, cells }; } };
      }
      if (named !== null && groups[0]![0] !== named) {
        return { kind: 'mistake', signs: here, text: axis === 'row' && named === -1 ? 'The highlighted sign is not a bare vowel. It turns up inside words.' : `The highlighted ${kind} has the wrong ${axis === 'row' ? 'consonant' : 'vowel'}. Clear its name and test the towns again.`, apply: axis === 'row' && named === -1 ? (x) => { const cells = new Map(x.cells); for (const s of here) cells.delete(s); return { ...x, cells }; } : (x) => { const m = rename(d, x, axis, i, null); return m.ok ? m.next : null; } };
      }
    }
  }
  const pinned = [...n.pins].find(([s, x]) => truth(s).c !== x.c || truth(s).v !== x.v)?.[0];
  if (pinned !== undefined) {
    return { kind: 'mistake', signs: [pinned], text: 'A name you tried does not hold: the highlighted sign has the wrong sound.', apply: (x) => lift(x, pinned) };
  }
  const vowel = [...n.cells].find(([s, [r]]) => truth(s).c < 0 && r !== vowelRow(n))?.[0];
  if (vowel !== undefined) {
    return { kind: 'mistake', signs: [vowel], text: 'The highlighted sign only ever begins a word. That is how a bare vowel behaves, so it belongs in the last row.', apply: (x) => { const cells = new Map(x.cells); cells.delete(vowel); return { ...x, cells }; } };
  }
  if (n.base !== null && n.base !== d.base) {
    return { kind: 'mistake', signs: [], text: 'The numbers do not add up yet. Check the last line of any tablet that ends in a total.', apply: (x) => ({ ...x, base: null }) };
  }
  return null;
}

const together = (n: Notebook, signs: readonly SignId[], axis: 0 | 1) => {
  const at = signs.map((s) => n.cells.get(s)?.[axis]);
  return at.every((x) => x !== undefined && x === at[0]);
};

/** Put a group into one row or column, keeping whatever the player already has. */
function gatherInto(d: Dig, n: Notebook, group: readonly SignId[], axis: 0 | 1): Notebook | null {
  const truth = (s: SignId) => d.truth.signs[s]!;
  let cur = n;
  const lines = axis === 0 ? vowelRow(n) : n.colNames.length;
  const other = axis === 0 ? n.colNames.length : vowelRow(n);
  const keyOf = (s: SignId, a: 0 | 1) => (a === 0 ? truth(s).c : truth(s).v);
  /** The line already holding this sound, or an empty one. */
  const lineFor = (s: SignId, a: 0 | 1, limit: number): number => {
    const mine = [...cur.cells].find(([t, at]) => keyOf(t, a) === keyOf(s, a) && at[a] < limit);
    if (mine) return mine[1][a];
    const names = a === 0 ? cur.rowNames : cur.colNames;
    const named = names.indexOf(keyOf(s, a));
    if (named >= 0) return named;
    const used = new Set([...cur.cells.values()].map((at) => at[a]));
    for (let i = 0; i < limit; i++) if (names[i] === null && !used.has(i)) return i;
    return -1;
  };
  for (const s of group) {
    const main = lineFor(group.find((t) => cur.cells.has(t)) ?? group[0]!, axis, lines);
    const cross = cur.cells.get(s)?.[axis === 0 ? 1 : 0] ?? lineFor(s, axis === 0 ? 1 : 0, other);
    if (main < 0 || cross < 0) return null;
    const [r, c] = axis === 0 ? [main, cross] : [cross, main];
    const there = signAt(cur, r, c);
    if (there !== null && there !== s) return null;
    cur = place(cur, s, r, c);
  }
  return cur;
}

/**
 * Join lines that hold the same sound and drop names from empty ones. Only used when a step has no
 * room to be carried out, and only on a grid without mistakes, where such joins cannot collide.
 */
function tidy(d: Dig, n: Notebook): Notebook {
  let cur: Notebook = n;
  for (const axis of ['row', 'col'] as const) {
    const a = axis === 'row' ? 0 : 1;
    const part = (s: SignId) => (a === 0 ? d.truth.signs[s]!.c : d.truth.signs[s]!.v);
    const first = new Map<number, number>();
    const limit = axis === 'row' ? vowelRow(n) : n.colNames.length;
    for (let i = 0; i < limit; i++) {
      const s = [...cur.cells].find(([, xy]) => xy[a] === i)?.[0];
      if (s === undefined) {
        const m = rename(d, cur, axis, i, null);
        if (m.ok) cur = m.next;
      } else if (first.has(part(s))) {
        const m = merge(d, cur, axis, i, first.get(part(s))!);
        if (m.ok) cur = m.next;
      } else first.set(part(s), i);
    }
  }
  return cur;
}

export function nextHint(d: Dig, n: Notebook): Hint {
  const h = step(d, n);
  const act = h.apply;
  return act ? { ...h, apply: (x) => act(x) ?? act(tidy(d, x)) } : h;
}

function step(d: Dig, n: Notebook): Hint {
  const wrong = mistake(d, n);
  if (wrong) return wrong;

  if (n.base === null) {
    return {
      kind: 'numbers', signs: [],
      text: 'Start with the numbers. Some tablets end in a total. Set how many strokes the second mark is worth until every total agrees with the lines above it.',
      apply: (x) => ({ ...x, base: d.base }),
    };
  }
  const ev = gather(d);
  const known = (g: EndingGroup) => g.signs.every((s) => isRead(n, s));
  const row = ev.rows.find((g) => !together(n, g.signs, 0) && !known(g));
  if (row) {
    const pic = PICTURE_NAMES[row.picture!];
    return {
      kind: 'row', signs: row.signs, word: row.words[0]!,
      text: `${row.words.length} words beside the picture of a ${pic === 'woman' ? 'man or woman' : pic} begin alike and differ only in the last sign. It is one word with different endings, so those last signs share a consonant: same row.`,
      apply: (x) => gatherInto(d, x, row.signs, 0),
    };
  }
  const col = ev.cols.find((g) => !together(n, g.signs, 1) && !known(g));
  if (col) {
    const what = col.picture === 'man' ? 'men' : col.picture === 'woman' ? 'women' : 'goods';
    const num = col.number === 'one' ? 'counted as exactly one' : col.number === 'many' ? 'counted as more than one' : 'with no number at all';
    return {
      kind: 'column', signs: col.signs,
      text: `Look at the last signs of every word for ${what} ${num}. The same ending does the same job, so they share a vowel: same column.`,
      apply: (x) => gatherInto(d, x, col.signs, 1),
    };
  }
  const sol = solve(d);
  const next = sol.steps.find((s) => !matches(n, s.crib.word, s.match) && s.crib.word.some((id, i) => {
    // A worn-away vowel teaches nothing about a sign that has no row yet.
    const x = s.match.syllables[i]!;
    return x.v >= 0 ? !isRead(n, id) : n.cells.has(id) && readSign(n, id)!.c === null;
  }));
  if (next) {
    const thing = next.crib.pool === 'town' ? 'town' : 'glossary word';
    return {
      kind: 'name', signs: next.crib.word, word: next.crib.word,
      text: `The highlighted ${next.crib.pool === 'town' ? 'word stands beside a walled town' : 'word has no picture'}. Going by its length, its repeated signs and your grid, only one ${thing} can fit: ${next.match.label} (${spell(d.sounds, next.match.syllables, '‑')}).`,
      apply: (x) => { const m = suppose(d, x, next.crib.word, next.match); return m.ok ? m.next : null; },
    };
  }
  const left = [...sol.signs].find(([s]) => !isRead(n, s));
  if (left) {
    const [s, x] = left;
    const r = readSign(n, s);
    return {
      kind: 'sign', signs: [s],
      text: `The highlighted sign can only be ${spell(d.sounds, [x])}. ${r ? 'Its row and column just need names.' : 'Every other reading is taken, or breaks a word.'}`,
      apply: (y) => {
        const m = suppose(d, y, [s], { id: '', label: spell(d.sounds, [x]), syllables: [x] });
        return m.ok ? m.next : null;
      },
    };
  }
  return { kind: 'letter', signs: [], text: 'Every sign has a sound. Break the envelope and read the letter.' };
}
