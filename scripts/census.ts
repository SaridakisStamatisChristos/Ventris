/** Survey many digs: how hard are they, how long do they take to make? */
import { excavate } from '../src/core/dig';
import { solve } from '../src/core/solver';
import type { Tier } from '../src/core/types';

const n = Number(process.argv[2] ?? 60);
for (const tier of [1, 2, 3] as Tier[]) {
  const rows = Array.from({ length: n }, (_, i) => {
    const t0 = performance.now();
    const d = excavate(`census-${i}`, tier);
    const ms = performance.now() - t0;
    const s = solve(d);
    return { ms, attempts: d.attempts, signs: d.signCount, tablets: d.tablets.length, rounds: s.rounds, openings: s.openings };
  });
  const stat = (k: keyof (typeof rows)[number]) => {
    const xs = rows.map((r) => r[k]).sort((a, b) => a - b);
    return [xs[0]!, xs[xs.length >> 1]!, xs[xs.length - 1]!].map((x) => Math.round(x)).join('/');
  };
  console.log(`tier ${tier} min/median/max`, Object.fromEntries((['ms', 'attempts', 'signs', 'tablets', 'rounds', 'openings'] as const).map((k) => [k, stat(k)])));
}
