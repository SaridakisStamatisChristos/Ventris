import { gather, wordKey } from './evidence';
import { Rng } from './rng';
import { possibleBases, solve } from './solver';
import {
  capital, spell, syl,
  type Dig, type Entry, type LetterWord, type Named, type Phonology, type Picture, type PublicDig,
  type Role, type SignId, type Syllable, type Tablet, type Tier,
} from './types';
import { CONCEPTS, conceptsIn, GOODS, LETTERS, TRADES, type Clause, type Term } from './words';

/** Bump when a change would make an old link dig up something different. */
export const EDITION = 1;

interface TierSpec {
  consonants: number; towns: number; spareTowns: number; trades: number; goods: number;
  recorded: string[]; glossary: number; bases: number[]; worn: boolean; damage: number;
}
export const TIERS: Readonly<Record<Tier, TierSpec>> = {
  1: { consonants: 5, towns: 5, spareTowns: 0, trades: 3, goods: 4, recorded: ['total', 'gave', 'owes', 'received'], glossary: 12, bases: [5, 6, 8, 10], worn: false, damage: 0 },
  2: { consonants: 7, towns: 7, spareTowns: 1, trades: 5, goods: 6, recorded: ['total', 'gave', 'owes', 'received', 'to', 'god'], glossary: 16, bases: [5, 6, 8, 10], worn: false, damage: 3 },
  3: { consonants: 9, towns: 9, spareTowns: 2, trades: 6, goods: 8, recorded: ['total', 'gave', 'owes', 'received', 'to', 'god', 'king', 'queen'], glossary: 21, bases: [5, 6, 8, 10, 12], worn: true, damage: 6 },
};

interface Noun { id: string; stem: Syllable[]; final: number; picture: Picture | null; many: string }
interface Grammar { endings: Record<Role, number>; order: 'SOV' | 'SVO' | 'VSO'; postpositions: boolean }

const same = (a: readonly Syllable[], b: readonly Syllable[]) =>
  a.length === b.length && a.every((x, i) => x.c === b[i]!.c && x.v === b[i]!.v);
const code = (x: Syllable) => (x.c + 1) * 8 + x.v;

function sounds(r: Rng, tier: Tier): Phonology {
  const vowels = { 1: ['aiu', 'aio', 'aeo'], 2: ['aeio', 'aeiu', 'aiou'], 3: ['aeiou'] }[tier];
  const rest = r.shuffle([...'rlpdwshgbyz']);
  // Leave out one of each easily confused pair unless the language is large.
  const consonants = [...'tknm', ...rest].slice(0, TIERS[tier].consonants);
  return { consonants: consonants.sort(), vowels: [...r.pick(vowels)] };
}

class Coiner {
  private readonly cw: number[];
  private readonly vw: number[];
  private readonly used: Syllable[][] = [];
  readonly pool = new Map<number, Syllable>();

  constructor(private readonly r: Rng, p: Phonology) {
    this.cw = p.consonants.map(() => r.range(2, 7));
    this.vw = p.vowels.map(() => r.range(3, 6));
  }

  private fresh(first: boolean, closed: boolean): Syllable {
    if (closed) {
      const xs = [...this.pool.values()].filter((x) => first || x.c >= 0);
      if (xs.length) return this.r.pick(xs);
    }
    const c = first && this.r.chance(28) ? -1 : this.r.weighted(this.cw);
    return syl(c, this.r.weighted(this.vw));
  }

  raw(length: number, closedPct: number): Syllable[] {
    return Array.from({ length }, (_, i) => this.fresh(i === 0, this.r.chance(closedPct)));
  }

  claim(w: Syllable[]): boolean {
    if (this.used.some((u) => same(u, w))) return false;
    this.used.push(w);
    return true;
  }

  learn(w: readonly Syllable[]): void {
    for (const x of w) this.pool.set(code(x), x);
  }

  coin(lo: number, hi: number, closedPct: number, ok: (w: Syllable[]) => boolean = () => true): Syllable[] {
    for (let i = 0; i < 300; i++) {
      const w = this.raw(this.r.range(lo, hi), closedPct);
      if (ok(w) && this.claim(w)) return w;
    }
    throw new Error('language ran out of words');
  }
}

const wear = (w: readonly Syllable[]): Syllable[] => [...w.slice(0, -1), syl(w[w.length - 1]!.c, -1)];

function grammar(r: Rng, tier: Tier): Grammar {
  const v = r.shuffle([0, 1, 2, 3, 4].slice(0, { 1: 3, 2: 4, 3: 5 }[tier]));
  const endings = tier === 1
    ? { msg: v[0]!, fsg: v[1]!, mpl: v[2]!, fpl: v[2]!, gen: v[2]! }
    : { msg: v[0]!, fsg: v[1]!, mpl: v[2]!, fpl: v[3]!, gen: v[4] ?? v[0]! };
  return { endings, order: r.pick(['SOV', 'SVO', 'VSO'] as const), postpositions: r.chance(50) };
}

type Spoken = { word: Syllable[]; picture: Picture | null; count: number | null };

function attempt(seed: string, tier: Tier, n: number): Dig | null {
  const r = new Rng(`ventris/${EDITION}/${tier}/${seed}/${n}`);
  const spec = TIERS[tier];
  const p = sounds(r, tier);
  const gram = grammar(r, tier);
  const coin = new Coiner(r, p);

  // Towns and the words that will appear on the records supply the known sounds.
  const townWords: Syllable[][] = [];
  for (let i = 0; i < spec.towns + spec.spareTowns; i++) {
    const w = coin.coin(tier === 1 ? 2 : 3, 4, tier === 1 ? 15 : 10, (x) => {
      const shown = spec.worn ? wear(x) : x;
      return !townWords.some((t) => same(spec.worn ? wear(t) : t, shown));
    });
    townWords.push(w);
    if (i < spec.towns) coin.learn(w);
  }
  const gloss = new Map<string, Syllable[]>();
  for (const id of spec.recorded) {
    const w = coin.coin(2, tier === 1 ? 3 : 4, 30);
    gloss.set(id, w);
    coin.learn(w);
  }

  // Nouns are stem + consonant + ending, so their last sign changes while the consonant stays.
  const nouns: Noun[] = [];
  const finals = r.shuffle(p.consonants.map((_, i) => i));
  const trades = r.shuffle(TRADES).slice(0, spec.trades);
  const goods = r.shuffle(GOODS).slice(0, spec.goods);
  const stems: Syllable[][] = [];
  const nounForms = (stem: Syllable[], final: number) => p.vowels.map((_, v) => [...stem, syl(final, v)]);
  const addNoun = (id: string, picture: Picture | null, many: string) => {
    const final = finals[nouns.length % finals.length]!;
    for (let i = 0; i < 300; i++) {
      const stem = coin.raw(r.range(1, tier === 1 ? 2 : 3), 92);
      if (stems.some((s) => same(s, stem))) continue;
      const forms = nounForms(stem, final);
      if (!forms.every((f) => !townWords.some((t) => same(t, f)) && ![...gloss.values()].some((t) => same(t, f)))) continue;
      stems.push(stem);
      forms.forEach((f) => coin.claim(f));
      nouns.push({ id, picture, many, stem, final });
      return;
    }
    throw new Error('no stem');
  };
  trades.forEach((t) => addNoun(t.id, null, t.many));
  goods.forEach((t) => addNoun(t.id, t.id, t.many));
  const form = (x: Noun, role: Role) => [...x.stem, syl(x.final, gram.endings[role])];
  const people = nouns.filter((x) => !x.picture);
  const things = nouns.filter((x) => x.picture);

  // ---- the archive ----
  const base = r.pick(spec.bases);
  const cap = base ** 3 - 1;
  const several = () => {
    const big = r.chance(45);
    return big ? r.range(base + 1, Math.min(cap, base * (base + 3)) >> 1) : r.range(2, base * 2);
  };
  let towns = r.shuffle(townWords.slice(0, spec.towns));
  let turn = 0;
  const nextTown = (): Spoken => {
    if (turn === towns.length) { towns = r.shuffle(towns); turn = 0; }
    return { word: towns[turn++]!, picture: 'town', count: null };
  };
  const plain = (id: string, count: number | null = null): Spoken => ({ word: gloss.get(id)!, picture: null, count });
  const drafts: { lines: Spoken[][]; summed: boolean }[] = [];

  const census: Spoken[] = [];
  for (const who of people) {
    const roles: Role[] = ['msg', 'mpl', 'fsg', 'fpl'];
    // Everyone is recorded in every form but, sometimes, one.
    // The plural always survives, because the letter may need it.
    const skip = tier > 1 && r.chance(50) ? r.pick([0, 2, 3]) : -1;
    roles.forEach((role, i) => {
      if (i === skip) return;
      census.push({ word: form(who, role), picture: role[0] === 'm' ? 'man' : 'woman', count: role.endsWith('sg') ? 1 : several() });
    });
  }
  const stock: Spoken[] = things.flatMap((x) => [
    { word: form(x, 'msg'), picture: x.picture, count: 1 },
    { word: form(x, 'mpl'), picture: x.picture, count: several() },
  ]);
  const chunk = (xs: Spoken[], lo: number, hi: number) => {
    const pile = r.shuffle(xs);
    const out: Spoken[][] = [];
    while (pile.length) {
      let k = r.range(lo, hi);
      if (pile.length - k < lo) k = pile.length;
      out.push(pile.splice(0, Math.min(k, hi + lo)));
    }
    return out;
  };
  for (const lines of chunk(census, 3, 4)) {
    const sum = lines.reduce((a, l) => a + l.count!, 0);
    drafts.push({ lines: [[nextTown()], ...lines.map((l) => [l]), [plain('total', sum)]], summed: true });
  }
  const verbs = r.shuffle(['gave', 'owes', 'received']);
  chunk(stock, 2, 3).forEach((lines, i) => {
    const offering = tier > 1 && i % 3 === 2;
    const whom = offering ? r.pick(spec.recorded.filter((x) => ['god', 'king', 'queen'].includes(x))) : null;
    const head = whom
      ? [nextTown(), ...(gram.postpositions ? [plain(whom), plain('to')] : [plain('to'), plain(whom)])]
      : [nextTown(), plain(verbs[i % 3]!)];
    drafts.push({ lines: [head, ...lines.map((l) => [l])], summed: false });
  });
  // Collections: one commodity, many towns.
  const collections = { 1: 1, 2: 2, 3: 2 }[tier];
  for (let i = 0; i < collections; i++) {
    const what = r.pick(things);
    const from = Array.from({ length: 3 }, () => ({ ...nextTown(), count: several() }));
    if (new Set(from.map((f) => f.word)).size < 3) return null;
    const sum = from.reduce((a, l) => a + l.count, 0);
    drafts.push({
      lines: [[plain(verbs[(i + 1) % 3]!)], ...from.map((f) => [f]), [plain('total'), { word: form(what, 'mpl'), picture: what.picture, count: sum }]],
      summed: true,
    });
  }
  // Holdings: goods belonging to a tradesman, the only place the fifth ending appears.
  if (tier === 3) {
    for (const who of people) {
      const what = r.shuffle(things).slice(0, 2);
      drafts.push({
        lines: [[nextTown(), { word: form(who, 'gen'), picture: 'man', count: null }], ...what.map((x) => [{ word: form(x, 'mpl'), picture: x.picture, count: several() }])],
        summed: false,
      });
    }
  }
  for (const id of spec.recorded) {
    if (drafts.some((d) => d.lines.flat().some((e) => e.word === gloss.get(id)))) continue;
    const verb = !['god', 'king', 'queen', 'to'].includes(id);
    if (verb) return null;
    const head = gram.postpositions ? [plain(id === 'to' ? 'god' : id), plain('to')] : [plain('to'), plain(id === 'to' ? 'god' : id)];
    const x = r.pick(things);
    drafts.push({ lines: [[nextTown(), ...head], [{ word: form(x, 'mpl'), picture: x.picture, count: several() }]], summed: false });
  }
  if (drafts.some((d) => d.lines.flat().some((e) => e.count !== null && e.count > cap))) return null;

  // ---- signs ----
  const inventory = new Map<number, Syllable>();
  for (const d of drafts) for (const e of d.lines.flat()) for (const x of e.word) inventory.set(code(x), x);
  const signs = r.shuffle([...inventory.values()]);
  const idOf = new Map(signs.map((x, i) => [code(x), i]));
  const write = (w: readonly Syllable[]): SignId[] => w.map((x) => idOf.get(code(x))!);

  // ---- the letter, spelled only with signs the archive can teach ----
  coin.pool.clear();
  coin.learn(signs);
  const letterPlan = r.pick(LETTERS);
  const vocabulary = [...new Set([...spec.recorded, ...conceptsIn(letterPlan)])];
  const spares = r.shuffle(Object.keys(CONCEPTS).filter((k) => !vocabulary.includes(k)));
  while (vocabulary.length < spec.glossary) vocabulary.push(spares.pop()!);
  for (const id of vocabulary) if (!gloss.has(id)) gloss.set(id, coin.coin(2, 4, 100));

  const label = (w: Syllable[]) => capital(spell(p, spec.worn ? wear(w) : w));
  const [a, b] = r.shuffle(townWords.slice(0, spec.towns));
  const who = r.pick(people), what = r.pick(things);
  const size = r.range(base + 1, Math.min(cap, base * base * 2));
  const say = (t: Term): LetterWord => {
    if ('g' in t) return { signs: write(gloss.get(t.g)!), gloss: CONCEPTS[t.g]!, count: null };
    if ('town' in t) { const w = t.town === 'A' ? a! : b!; return { signs: write(w), gloss: label(w), count: null }; }
    const [x, role] = 'trade' in t ? [who, 'mpl' as const] : [what, 'mpl' as const];
    return { signs: write(form(x, role)), gloss: x.many, count: size };
  };
  const speak = (c: Clause): LetterWord[] => {
    const s = c.s ? [say(c.s)] : [];
    if (c.all) s.unshift(say({ g: 'all' }));
    const o = c.o ? [say(c.o)] : [];
    const v = [...(c.not ? [say({ g: 'not' })] : []), ...(c.v ? [say({ g: c.v })] : [])];
    const x = (c.x ?? []).flatMap(([prep, t]) => (gram.postpositions ? [say(t), say({ g: prep })] : [say({ g: prep }), say(t)]));
    return { SOV: [...s, ...x, ...o, ...v], SVO: [...s, ...v, ...o, ...x], VSO: [...v, ...s, ...o, ...x] }[gram.order];
  };
  const translation = letterPlan.english
    .replaceAll('{N}', String(size)).replaceAll('{trade}', who.many).replaceAll('{good}', what.many)
    .replaceAll('{A}', label(a!)).replaceAll('{B}', label(b!));

  const towns2 = townWords.map((w) => ({ w, named: { id: label(w), label: label(w), syllables: spec.worn ? wear(w) : w } satisfies Named }));
  const tablets: Tablet[] = r.shuffle(drafts).map((d, id) => ({
    id,
    summed: d.summed,
    lines: d.lines.map((l) => l.map((e): Entry => ({ signs: write(e.word), picture: e.picture, count: e.count }))),
  }));
  const pub: PublicDig = {
    seed, tier, sounds: p, signCount: signs.length, tablets, base, worn: spec.worn,
    towns: towns2.map((t) => t.named).sort((x, y) => x.label.localeCompare(y.label, 'en')),
    glossary: vocabulary
      .map((id) => ({ id, label: CONCEPTS[id]!, syllables: gloss.get(id)! }))
      .sort((x, y) => spell(p, x.syllables).localeCompare(spell(p, y.syllables), 'en')),
  };

  const bases = possibleBases(pub);
  if (bases.length !== 1) return null;
  const answer = solve(pub);
  if (!answer.solved) return null;
  if (tier === 1 && answer.openings < 2) return null;

  const letter = letterPlan.clauses.map(speak);
  const damaged = damage(pub, r, spec.damage, letter.flat().filter((w) => w.count !== null).map((w) => wordKey(w.signs)));
  return {
    ...damaged,
    attempts: n + 1,
    truth: {
      signs,
      letter,
      translation,
      townNames: Object.fromEntries(towns2.map((t) => [t.named.id, t.w])),
    },
  };
}

/** Break signs off words, keeping each break only if the dig can still be solved without it. */
function damage(d: PublicDig, r: Rng, wanted: number, spare: readonly string[]): PublicDig {
  let current = d;
  for (let i = 0, made = 0; i < wanted * 4 && made < wanted; i++) {
    const t = r.int(current.tablets.length);
    const l = r.int(current.tablets[t]!.lines.length);
    const line = current.tablets[t]!.lines[l]!;
    const e = r.int(line.length);
    const entry = line[e]!;
    if (spare.includes(wordKey(entry.signs))) continue;
    if (entry.lost || current.tablets[t]!.lines.flat().some((x) => x.lost)) continue;
    const at = r.chance(50) ? 0 : entry.signs.length - 1;
    const broken: Entry = { ...entry, lost: [at] };
    const next: PublicDig = {
      ...current,
      tablets: current.tablets.map((tab, ti) => ti !== t ? tab : {
        ...tab, lines: tab.lines.map((ln, li) => (li !== l ? ln : ln.map((x, xi) => (xi === e ? broken : x)))),
      }),
    };
    if (gather(next).seen.size !== d.signCount || !solve(next).solved) continue;
    current = next;
    made++;
  }
  return current;
}

export function excavate(seed: string, tier: Tier): Dig {
  for (let n = 0; n < 5000; n++) {
    let dig: Dig | null = null;
    try { dig = attempt(seed, tier, n); } catch { /* this language did not work out; coin another */ }
    if (dig) return dig;
  }
  throw new Error(`No solvable dig for "${seed}"`);
}
