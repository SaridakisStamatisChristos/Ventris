# Ventris

**Play: https://saridakisstamatischristos.github.io/Ventris/**

A palace burned, and the fire baked its clay records hard. Nobody alive can read them.

Every seed invents a language, a script to write it in, a way of counting, and a pile of tablets. You decipher them the way Alice Kober and Michael Ventris opened Linear B: by working out which signs belong together long before knowing how any of them sound. The last tablet is still in its clay envelope. It is the last thing the palace wrote.

![A half-deciphered palace archive](docs/desk.png)

## How a dig is cracked

1. **Count.** Some tablets end in a total. The number base changes from dig to dig, and only one value makes every sum work.
2. **Compare.** Words change their last sign for one or many, man or woman. The signs that take turns at the end of one word share a consonant (Kober's triplets).
3. **Sort.** Those signs go in one row of the grid. Endings that do the same job share a vowel, so they go in one column. Rows and columns can stay nameless for as long as you like.
4. **Name.** A walled town marks a place, and later travellers recorded the town names. Fit one, and its rows and columns take their sounds across every tablet at once.
5. **Read.** Break the envelope.

| Size | Signs | What changes |
| --- | --- | --- |
| Shrine | about 16 | Three vowels, five consonants |
| Storehouse | about 28 | Broken tablets, and a town in the list that never appears |
| Palace | about 44 | A fifth ending, and town names that have lost their last vowel |

Links hold the whole dig: `#palace/amber` hides the same language for everyone.

## You never have to guess

Each dig has to pass a check before anyone sees it. The logic engine in [`src/core/solver.ts`](src/core/solver.ts) receives a `PublicDig`: the tablets, the town list and the glossary, without the answer key. It never guesses. It only strikes out readings that would contradict the evidence, and the dig is thrown away unless exactly one syllable is left for every sign. Signs are only broken off tablets when the dig still passes without them.

So every dig has one solution, and it can be reached by reasoning. Hints come from the same engine: each gives the next step from where your own grid stands, with the reason. Hints also compare your grid with the answer key, so that they can point out a mistake.

What it does not prove is how hard a dig *feels*. The sizes are a guide.

## What is invented and what is real

The method is real, and so are the tablet formulas it relies on: lists of people and goods with pictures and numbers, totals, town names, broken edges, fire. The simplifications are deliberate: endings are perfectly regular, spelling is exact, and the glossary survives intact. Linear B offered none of those comforts.

## Code

TypeScript, no runtime dependencies beyond two self-hosted fonts.

```
src/core   the language, tablets, scripts, logic engine, notebook and hints; no DOM
src/ui     the desk
tests      180 digs checked against their answer keys, plus the notebook rules
e2e        whole games played in a browser, on phone and desktop sizes
```

```sh
npm ci
npm run dev
npm test
npm run build && npm run e2e   # needs: npx playwright install chromium
npm run census                 # survey many digs: size, attempts, solving rounds
```

Generation uses integer-only randomness, so a link digs up the same tablets in every browser. If you change the generator, bump `EDITION` in `src/core/dig.ts` and update the golden snapshot.
