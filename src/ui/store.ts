import type { Tier } from '../core/types';

export const TIER_SLUGS: Readonly<Record<Tier, string>> = { 1: 'shrine', 2: 'storehouse', 3: 'palace' };
export const TIER_INFO: Readonly<Record<Tier, { name: string; note: string }>> = {
  1: { name: 'Shrine', note: 'About 16 signs and 8 tablets. Start here.' },
  2: { name: 'Storehouse', note: 'About 28 signs. Some tablets are broken.' },
  3: { name: 'Palace', note: 'About 44 signs, and time has worn the ends off the town names.' },
};

export interface Site { seed: string; tier: Tier }

export const cleanSeed = (s: string): string => s.normalize('NFC').trim().replace(/\s+/g, ' ').slice(0, 40).toLowerCase();

export function readHash(hash: string): Site | null {
  const m = /^#([a-z]+)\/(.+)$/.exec(hash);
  if (!m) return null;
  const tier = ([1, 2, 3] as Tier[]).find((t) => TIER_SLUGS[t] === m[1]);
  try {
    const seed = cleanSeed(decodeURIComponent(m[2]!));
    return tier && seed ? { seed, tier } : null;
  } catch { return null; }
}
export const hashOf = (s: Site): string => `#${TIER_SLUGS[s.tier]}/${encodeURIComponent(s.seed)}`;

const key = (s: Site) => `ventris1:${s.tier}:${s.seed}`;
export function load(name: string): unknown {
  try { return JSON.parse(localStorage.getItem(name) ?? 'null'); } catch { return null; }
}
export function save(name: string, value: unknown): void {
  try { localStorage.setItem(name, JSON.stringify(value)); } catch { /* private mode: play on without saving */ }
}
export const loadGame = (s: Site): unknown => load(key(s));
export const saveGame = (s: Site, value: unknown): void => save(key(s), value);

export const today = (): string => {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
};

const HILLS = ['amber', 'ash', 'basalt', 'bramble', 'cedar', 'cinder', 'copper', 'crane', 'cypress', 'dust', 'ember', 'falcon', 'fennel', 'flint', 'harbour', 'heron', 'juniper', 'lantern', 'laurel', 'marble', 'myrtle', 'olive', 'osprey', 'pumice', 'quarry', 'raven', 'reed', 'saffron', 'salt', 'sorrel', 'sparrow', 'thistle', 'thyme', 'umber', 'willow'];
export function randomHill(): string {
  const n = crypto.getRandomValues(new Uint32Array(3));
  return `${HILLS[n[0]! % HILLS.length]} ${HILLS[n[1]! % HILLS.length]} ${(n[2]! % 90) + 10}`;
}
