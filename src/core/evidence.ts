import { intact, type Entry, type Picture, type PublicDig, type SignId } from './types';

/**
 * What a careful reader can collect from the tablets without knowing a single sound.
 * This is Alice Kober's half of the work.
 */
export interface EndingGroup {
  /** Signs standing at the end of the grouped words. */
  readonly signs: readonly SignId[];
  readonly words: readonly (readonly SignId[])[];
  readonly picture: Picture | null;
  /** 'one' | 'many' | 'none' for column groups. */
  readonly number?: Quantity;
}
export type Quantity = 'one' | 'many' | 'none';

export interface Crib {
  readonly word: readonly SignId[];
  readonly pool: 'town' | 'gloss';
}

export interface Evidence {
  /** Signs seen anywhere but the start of a word: they cannot be bare vowels. */
  readonly medial: ReadonlySet<SignId>;
  readonly seen: ReadonlySet<SignId>;
  /** One word changing its ending: same consonant, different vowels. */
  readonly rows: readonly EndingGroup[];
  /** Different words in the same role: same vowel. */
  readonly cols: readonly EndingGroup[];
  readonly cribs: readonly Crib[];
}

export const wordKey = (w: readonly SignId[]): string => w.join('-');
const isPerson = (p: Picture | null) => p === 'man' || p === 'woman';

export const quantityOf = (e: Entry): Quantity =>
  e.count === null ? 'none' : e.count === 1 ? 'one' : 'many';

export function entriesOf(d: PublicDig): Entry[] {
  return d.tablets.flatMap((t) => t.lines.flat());
}

export function gather(d: PublicDig): Evidence {
  const medial = new Set<SignId>();
  const seen = new Set<SignId>();
  const lexemes = new Map<string, { words: Map<string, readonly SignId[]>; picture: Picture }>();
  const roles = new Map<string, { words: Map<string, readonly SignId[]>; picture: Picture; number: Quantity }>();
  const cribs = new Map<string, Crib>();

  for (const e of entriesOf(d)) {
    e.signs.forEach((s, i) => {
      if (e.lost?.includes(i)) return;
      seen.add(s);
      if (i > 0) medial.add(s);
    });
    if (!intact(e)) continue;
    const key = wordKey(e.signs);
    if (e.picture === null || e.picture === 'town') {
      cribs.set(key, { word: e.signs, pool: e.picture === 'town' ? 'town' : 'gloss' });
      continue;
    }
    const lexKey = isPerson(e.picture) ? `p:${wordKey(e.signs.slice(0, -1))}` : `g:${e.picture}`;
    const lex = lexemes.get(lexKey) ?? { words: new Map(), picture: e.picture };
    lex.words.set(key, e.signs);
    lexemes.set(lexKey, lex);

    const number = quantityOf(e);
    // All goods decline alike; a reader sees that from one tablet full of them.
    const roleKey = `${isPerson(e.picture) ? e.picture : 'goods'}:${number}`;
    const role = roles.get(roleKey) ?? { words: new Map(), picture: e.picture, number };
    role.words.set(key, e.signs);
    roles.set(roleKey, role);
  }

  const lastSigns = (ws: Iterable<readonly SignId[]>) => [...new Set([...ws].map((w) => w[w.length - 1]!))];
  const rows = [...lexemes.values()]
    .map((l) => ({ signs: lastSigns(l.words.values()), words: [...l.words.values()], picture: l.picture }))
    .filter((g) => g.signs.length > 1)
    .sort((a, b) => b.signs.length - a.signs.length);
  const cols = [...roles.values()]
    .map((r) => ({ signs: lastSigns(r.words.values()), words: [...r.words.values()], picture: r.picture, number: r.number }))
    .filter((g) => g.signs.length > 1)
    .sort((a, b) => b.signs.length - a.signs.length);
  return { medial, seen, rows, cols, cribs: [...cribs.values()] };
}

/** Merge groups that share a member. */
export function unite(groups: readonly (readonly SignId[])[]): SignId[][] {
  const out: Set<SignId>[] = [];
  for (const group of groups) {
    const hits = out.filter((o) => group.some((s) => o.has(s)));
    const merged = new Set<SignId>([...hits.flatMap((h) => [...h]), ...group]);
    for (const h of hits) out.splice(out.indexOf(h), 1);
    out.push(merged);
  }
  return out.map((s) => [...s]);
}
