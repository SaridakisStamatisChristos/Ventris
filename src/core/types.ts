/** A sign of the script. Ids are shuffled, so they say nothing about sound. */
export type SignId = number;

/** Consonant index, or -1 for a bare vowel; vowel index, or -1 where later speakers wore it away. */
export interface Syllable {
  readonly c: number;
  readonly v: number;
}

export type Tier = 1 | 2 | 3;

export type Picture =
  | 'town' | 'man' | 'woman'
  | 'sheep' | 'ox' | 'grain' | 'wine' | 'oil' | 'wheel'
  | 'tripod' | 'cloth' | 'sword' | 'fish' | 'fig' | 'axe';

export type Role = 'msg' | 'mpl' | 'fsg' | 'fpl' | 'gen';

/** One word on a tablet, with the picture and number written after it, if any. */
export interface Entry {
  readonly signs: readonly SignId[];
  readonly picture: Picture | null;
  readonly count: number | null;
  /** Indexes into `signs` that the fire or the spade destroyed. */
  readonly lost?: readonly number[];
}

export interface Tablet {
  readonly id: number;
  readonly lines: readonly (readonly Entry[])[];
  /** True when the last number should equal the sum of the ones above it. */
  readonly summed: boolean;
}

export interface Named {
  readonly id: string;
  /** What it means in English, or the spelling later writers used for a town. */
  readonly label: string;
  readonly syllables: readonly Syllable[];
}

export interface Phonology {
  readonly consonants: readonly string[];
  readonly vowels: readonly string[];
}

/** Everything the player can see. The logic engine is only ever given this. */
export interface PublicDig {
  readonly seed: string;
  readonly tier: Tier;
  readonly sounds: Phonology;
  readonly signCount: number;
  readonly tablets: readonly Tablet[];
  readonly base: number; // used only to draw digits; see digitsOf
  readonly towns: readonly Named[];
  readonly glossary: readonly Named[];
  readonly worn: boolean;
}

export interface LetterWord {
  readonly signs: readonly SignId[];
  readonly gloss: string;
  readonly count: number | null;
}

/** The answer key. */
export interface Truth {
  readonly signs: readonly Syllable[];
  readonly letter: readonly (readonly LetterWord[])[];
  readonly translation: string;
  readonly townNames: Readonly<Record<string, readonly Syllable[]>>;
}

export interface Dig extends PublicDig {
  readonly truth: Truth;
  readonly attempts: number;
}

export const syl = (c: number, v: number): Syllable => ({ c, v });

export function spell(p: Phonology, s: readonly Syllable[], sep = ''): string {
  return s
    .map((x) => (x.c < 0 ? '' : p.consonants[x.c]!) + (x.v < 0 ? '' : p.vowels[x.v]!))
    .join(sep);
}

export const capital = (s: string): string => s.charAt(0).toUpperCase() + s.slice(1);

/** Most significant first: [base², base, units]. */
export function digitsOf(n: number, base: number): [number, number, number] {
  return [Math.floor(n / (base * base)), Math.floor(n / base) % base, n % base];
}

export const intact = (e: Entry): boolean => !e.lost || e.lost.length === 0;
