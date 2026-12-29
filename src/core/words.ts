import type { Picture } from './types';

/** Later-tongue glossary. Keys are concepts; values are what the glossary prints. */
export const CONCEPTS: Readonly<Record<string, string>> = {
  total: 'total', gave: 'gave', owes: 'owes', received: 'received', to: 'to, for', from: 'from',
  god: 'god', king: 'king', queen: 'queen', ship: 'ships', sea: 'sea', gate: 'gate', burn: 'burns',
  come: 'comes', send: 'send', dead: 'dead', keep: 'keeps', oath: 'oath', not: 'not', open: 'open',
  water: 'water', harvest: 'harvest', enemy: 'enemy', night: 'night', messenger: 'messenger',
  we: 'we', remember: 'remember', silent: 'silent', all: 'all', gold: 'gold', fire: 'fire',
  child: 'child', bronze: 'bronze', road: 'road', moon: 'moon', house: 'house',
};

export interface Trade {
  readonly id: string;
  readonly many: string;
}
export const TRADES: readonly Trade[] = [
  { id: 'weaver', many: 'weavers' }, { id: 'rower', many: 'rowers' }, { id: 'potter', many: 'potters' },
  { id: 'herder', many: 'herders' }, { id: 'smith', many: 'smiths' }, { id: 'baker', many: 'bakers' },
  { id: 'watcher', many: 'watchers' }, { id: 'reaper', many: 'reapers' }, { id: 'healer', many: 'healers' },
];

export const GOODS: readonly { id: Picture; many: string }[] = [
  { id: 'sheep', many: 'sheep' }, { id: 'ox', many: 'oxen' }, { id: 'grain', many: 'measures of grain' },
  { id: 'wine', many: 'jars of wine' }, { id: 'oil', many: 'flasks of oil' }, { id: 'wheel', many: 'wheels' },
  { id: 'tripod', many: 'tripods' }, { id: 'cloth', many: 'cloths' }, { id: 'sword', many: 'swords' },
  { id: 'fish', many: 'fish' }, { id: 'fig', many: 'fig trees' }, { id: 'axe', many: 'axes' },
];

export type Term =
  | { g: string }
  | { town: 'A' | 'B' }
  | { trade: true }
  | { good: true };

export interface Clause {
  readonly s?: Term;
  readonly o?: Term;
  readonly v?: string;
  readonly not?: boolean;
  readonly all?: boolean;
  /** adposition + noun */
  readonly x?: readonly (readonly [string, Term])[];
}
export interface LetterPlan {
  readonly clauses: readonly Clause[];
  readonly english: string;
}

const g = (id: string): Term => ({ g: id });
const A: Term = { town: 'A' };
const B: Term = { town: 'B' };
const TRADE: Term = { trade: true };
const GOOD: Term = { good: true };

/** The last thing the palace wrote. {N}, {trade}, {good}, {A}, {B} are filled in per seed. */
export const LETTERS: readonly LetterPlan[] = [
  {
    clauses: [
      { s: g('ship'), v: 'come', x: [['from', g('sea')]] },
      { s: g('gate'), v: 'burn' },
      { o: TRADE, v: 'send', x: [['to', A]] },
    ],
    english: 'Ships are coming from the sea. The gate is burning. Send {N} {trade} to {A}.',
  },
  {
    clauses: [
      { s: g('king'), v: 'dead' },
      { s: g('queen'), o: g('oath'), v: 'keep' },
      { o: g('gate'), v: 'open', not: true },
      { o: TRADE, v: 'send', x: [['to', A]] },
    ],
    english: 'The king is dead. The queen keeps the oath. Do not open the gate. Send {N} {trade} to {A}.',
  },
  {
    clauses: [
      { s: g('water'), v: 'come', not: true },
      { s: g('harvest'), v: 'dead' },
      { s: A, o: GOOD, v: 'gave', x: [['to', g('god')]] },
      { s: g('god'), v: 'silent' },
    ],
    english: 'The water does not come. The harvest is dead. {A} gave {N} {good} to the god. The god is silent.',
  },
  {
    clauses: [
      { s: g('enemy'), v: 'come', x: [['from', A]] },
      { o: TRADE, v: 'send', x: [['to', B]] },
      { s: g('night'), v: 'come' },
      { s: g('we'), v: 'remember' },
    ],
    english: 'The enemy comes from {A}. Send {N} {trade} to {B}. Night is coming. We remember.',
  },
  {
    clauses: [
      { s: g('ship'), v: 'come', not: true, x: [['from', A]] },
      { s: g('sea'), v: 'silent' },
      { s: g('queen'), o: GOOD, v: 'keep' },
      { v: 'send', o: g('messenger'), x: [['to', B]] },
    ],
    english: 'The ships do not come from {A}. The sea is silent. The queen keeps {N} {good}. Send a messenger to {B}.',
  },
  {
    clauses: [
      { s: A, v: 'burn' },
      { s: B, v: 'silent' },
      { s: TRADE, v: 'come', all: true, x: [['to', g('sea')]] },
    ],
    english: '{A} is burning. {B} is silent. All {N} {trade} are coming to the sea.',
  },
  {
    clauses: [
      { s: g('messenger'), v: 'dead' },
      { s: g('enemy'), o: g('gold'), v: 'received' },
      { s: A, o: GOOD, v: 'owes', x: [['to', g('king')]] },
      { s: A, v: 'remember', not: true },
    ],
    english: 'The messenger is dead. The enemy received the gold. {A} owes {N} {good} to the king. {A} does not remember.',
  },
  {
    clauses: [
      { s: g('we'), o: GOOD, v: 'gave', x: [['to', g('god')]] },
      { s: g('god'), v: 'silent' },
      { s: g('fire'), v: 'come', x: [['from', g('sea')]] },
    ],
    english: 'We gave {N} {good} to the god. The god is silent. Fire is coming from the sea.',
  },
  {
    clauses: [
      { s: g('child'), v: 'king' },
      { s: A, o: g('oath'), v: 'keep' },
      { s: B, o: g('oath'), v: 'keep', not: true },
      { o: TRADE, v: 'send', x: [['to', A]] },
    ],
    english: 'The child is king. {A} keeps the oath. {B} does not keep the oath. Send {N} {trade} to {A}.',
  },
  {
    clauses: [
      { s: g('fire'), v: 'come' },
      { s: g('we'), o: GOOD, v: 'keep' },
      { o: g('gate'), v: 'open' },
      { o: A, v: 'remember' },
    ],
    english: 'The fire is coming. We are keeping {N} {good}. Open the gate. Remember {A}.',
  },
];

export function conceptsIn(plan: LetterPlan): string[] {
  const out = new Set<string>();
  const add = (t?: Term) => { if (t && 'g' in t) out.add(t.g); };
  for (const c of plan.clauses) {
    add(c.s); add(c.o);
    if (c.v) out.add(c.v);
    if (c.not) out.add('not');
    if (c.all) out.add('all');
    for (const [p, t] of c.x ?? []) { out.add(p); add(t); }
  }
  return [...out];
}
