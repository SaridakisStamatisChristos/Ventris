import { excavate } from '../core/dig';
import { wordKey } from '../core/evidence';
import { nextHint, type Hint } from '../core/hints';
import {
  emptyNotebook, isRead, lift, lookUp, matches, merge, pack, pictured, PICTURE_NAMES, place, rename, signAt,
  soundOf, suppose, unpack, valueIn, vowelRow, type Move, type Notebook,
} from '../core/notebook';
import { intact, spell, type Dig, type Entry, type Named, type Picture, type SignId, type Tier } from '../core/types';
import { Rng } from '../core/rng';
import { h } from './dom';
import { buildSprite, clayTexture, markPaths, numeral, pictureSvg, signSvg } from './sprite';
import { cleanSeed, hashOf, load, loadGame, randomHill, readHash, save, saveGame, TIER_INFO, today, type Site } from './store';

type Tab = 'tablets' | 'words' | 'grid' | 'names';
type Kind = 'town' | 'noun' | 'plain' | 'letter';
type Grouping = 'start' | 'end' | 'picture';
interface Focus { word: readonly SignId[]; index: number; kind: Kind }
interface Progress { note: Notebook; opened: boolean; openedWith: number; hints: number; seconds: number; won: boolean }
interface WordInfo { signs: readonly SignId[]; kind: Kind; seen: number; uses: { picture: Picture | null; number: string }[] }

const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

export class App {
  private site!: Site;
  private dig!: Dig;
  private note!: Notebook;
  private past: Notebook[] = [];
  private future: Notebook[] = [];
  private opened = false;
  private openedWith = 0;
  private hints = 0;
  private seconds = 0;
  private won = false;
  private focus: Focus | null = null;
  private hint: Hint | null = null;
  private tab: Tab = 'tablets';
  private grouping: Grouping = 'start';
  private marks!: [string, string, string];
  private words: WordInfo[] = [];
  private stats = new Map<SignId, { seen: number; first: number; last: number }>();
  private pics = new Map<string, { picture: Picture; many: boolean }>();
  /** Every drawn sign, so a change repaints text instead of rebuilding tablets. */
  private drawn: { sign: SignId; el: HTMLElement; out: HTMLElement }[] = [];
  private drawnWords: { word: readonly SignId[]; kind: Kind; el: HTMLElement; out: HTMLElement }[] = [];
  private drawnNumbers: { n: number; out: HTMLElement }[] = [];
  private drawnTotals: { parts: number[]; total: number; out: HTMLElement }[] = [];
  private toastTimer = 0;
  private jump = 0;

  private readonly sprite = h('div');
  private readonly title = h('p', { class: 'site' });
  private readonly tablets = h('section', { class: 'tablets', id: 'panel-tablets', 'aria-label': 'Tablets' });
  private readonly bench = h('section', { class: 'bench', 'aria-label': 'Workbench' });
  private readonly nav = h('nav', { class: 'tabs', 'aria-label': 'Views' });
  private readonly strip = h('div', { class: 'strip' });
  private readonly note$ = h('div', { class: 'hint', role: 'status' });
  private readonly toast = h('div', { class: 'toast', role: 'status', 'aria-live': 'polite' });
  private readonly undoBtn = h('button', { onclick: () => this.undo() }, 'Undo');
  private readonly redoBtn = h('button', { class: 'wide-only', onclick: () => this.redo() }, 'Redo');
  private readonly dialog = h('dialog', { class: 'sheet' });

  private readonly dock = h('footer', { class: 'dock' }, this.note$, this.strip, this.nav);

  constructor(private readonly root: HTMLElement) {}

  start(): void {
    document.documentElement.style.setProperty('--grain', clayTexture());
    this.root.append(
      this.sprite,
      h('header', { class: 'top' },
        h('div', { class: 'brand' }, h('h1', {}, 'Ventris'), this.title),
        h('div', { class: 'tools' },
          this.undoBtn, this.redoBtn,
          h('button', { onclick: () => this.askHint() }, 'Hint'),
          h('button', { class: 'wide-only', onclick: () => this.showMethod() }, 'How to'),
          h('button', { onclick: () => this.showDigs() }, 'Digs'))),
      h('main', { class: 'desk' }, this.tablets, this.bench),
      this.dock,
      this.toast, this.dialog,
    );
    this.dialog.addEventListener('click', (e) => { if (e.target === this.dialog) this.dialog.close(); });
    document.addEventListener('keydown', (e) => this.onKey(e));
    window.addEventListener('hashchange', () => {
      const s = readHash(location.hash);
      if (s && (s.seed !== this.site.seed || s.tier !== this.site.tier)) this.enter(s);
    });
    setInterval(() => {
      if (document.hidden || this.won) return;
      this.seconds++;
      if (this.seconds % 15 === 0) this.persist();
    }, 1000);
    document.addEventListener('visibilitychange', () => { if (document.hidden) this.persist(); });

    // The page always scrolls far enough to clear whatever the dock is showing.
    new ResizeObserver(() => document.documentElement.style.setProperty('--dock', `${this.dock.offsetHeight}px`)).observe(this.dock);

    const linked = readHash(location.hash);
    this.enter(linked ?? { seed: 'first light', tier: 1 });
    if (!load('ventris1:met')) this.showMethod(true);
  }

  // ---------------------------------------------------------------- state

  private enter(site: Site): void {
    let dig: Dig;
    try { dig = excavate(site.seed, site.tier); } catch {
      this.say(`Nothing lies under “${site.seed}”. Try another name.`);
      return;
    }
    this.site = site;
    this.dig = dig;
    history.replaceState(null, '', hashOf(site));
    const saved = loadGame(site) as Partial<Progress> | null;
    this.note = unpack(dig, saved?.note) ?? emptyNotebook(dig);
    this.opened = saved?.opened === true;
    this.openedWith = Number(saved?.openedWith) || 0;
    this.hints = Number(saved?.hints) || 0;
    this.seconds = Number(saved?.seconds) || 0;
    this.won = saved?.won === true;
    this.past = [];
    this.future = [];
    this.focus = null;
    this.hint = null;
    this.tab = 'tablets';
    this.marks = markPaths(dig);
    this.survey();
    this.sprite.replaceChildren(buildSprite(dig));
    this.title.textContent = `${TIER_INFO[site.tier].name} at ${site.seed}`;
    document.title = `Ventris: ${TIER_INFO[site.tier].name.toLowerCase()} at ${site.seed}`;
    this.drawTablets();
    this.update();
    window.scrollTo(0, 0);
  }

  private survey(): void {
    const words = new Map<string, WordInfo>();
    this.stats.clear();
    this.pics = pictured(this.dig);
    for (const e of this.dig.tablets.flatMap((t) => t.lines.flat())) {
      e.signs.forEach((s, i) => {
        if (e.lost?.includes(i)) return;
        const st = this.stats.get(s) ?? { seen: 0, first: 0, last: 0 };
        st.seen++;
        if (i === 0) st.first++;
        if (i === e.signs.length - 1) st.last++;
        this.stats.set(s, st);
      });
      if (!intact(e)) continue;
      const k = wordKey(e.signs);
      const w = words.get(k) ?? { signs: e.signs, kind: kindOf(e), seen: 0, uses: [] };
      w.seen++;
      const number = e.count === null ? '' : e.count === 1 ? 'one' : 'many';
      if (e.picture && !w.uses.some((u) => u.picture === e.picture && u.number === number)) w.uses.push({ picture: e.picture, number });
      words.set(k, w);
    }
    this.words = [...words.values()];
  }

  private persist(): void {
    saveGame(this.site, { note: pack(this.note), opened: this.opened, openedWith: this.openedWith, hints: this.hints, seconds: this.seconds, won: this.won });
  }

  private commit(next: Notebook): void {
    if (next === this.note) return;
    this.past.push(this.note);
    if (this.past.length > 300) this.past.shift();
    this.future = [];
    this.note = next;
    this.hint = null;
    this.update();
  }

  private attempt(m: Move, success?: string): boolean {
    if (!m.ok) {
      this.say(m.why, true);
      if (m.sign !== undefined) this.flash(m.sign);
      return false;
    }
    this.commit(m.next);
    if (success) this.say(success);
    return true;
  }

  private undo(): void { this.step(this.past, this.future); }
  private redo(): void { this.step(this.future, this.past); }
  private step(from: Notebook[], to: Notebook[]): void {
    const n = from.pop();
    if (!n) return;
    to.push(this.note);
    this.note = n;
    this.hint = null;
    this.update();
  }

  private select(word: readonly SignId[], index: number, kind: Kind): void {
    this.focus = { word, index, kind };
    this.jump = 0;
    this.update();
  }

  private go(tab: Tab): void {
    const moved = tab !== this.tab;
    this.tab = tab;
    this.update();
    if (moved && !isWide()) window.scrollTo(0, 0);
  }

  private onKey(e: KeyboardEvent): void {
    if (this.dialog.open) return;
    const t = e.target as HTMLElement;
    if (t.matches('input')) return;
    if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'z') {
      e.preventDefault();
      if (e.shiftKey) this.redo(); else this.undo();
    } else if ((e.key === 'ArrowRight' || e.key === 'ArrowLeft') && t.matches('.tablet .sign')) {
      const all = [...this.tablets.querySelectorAll<HTMLElement>('.sign:not([disabled])')];
      const next = all[all.indexOf(t) + (e.key === 'ArrowRight' ? 1 : -1)];
      if (next) { e.preventDefault(); next.focus(); }
    } else if (e.key === 'Escape') {
      this.focus = null;
      this.hint = null;
      this.update();
    }
  }

  // ---------------------------------------------------------------- tablets

  private drawTablets(): void {
    this.drawn = [];
    this.drawnWords = [];
    this.drawnNumbers = [];
    this.drawnTotals = [];
    const r = new Rng(`desk/${this.dig.seed}`);
    this.tablets.replaceChildren(h('div', { class: 'pile' },
      h('div', { class: 'slip', id: 'numbers' }),
      ...this.dig.tablets.map((t) => {
        const box = this.clay(r, `Tablet ${t.id + 1}`);
        const counts: number[] = [];
        for (const line of t.lines) {
          const row = h('div', { class: 'line' });
          for (const e of line) {
            row.append(this.drawEntry(e, r));
            if (e.count !== null) counts.push(e.count);
          }
          box.append(row);
        }
        if (t.summed) {
          const out = h('span', { class: 'sum' });
          this.drawnTotals.push({ parts: counts.slice(0, -1), total: counts[counts.length - 1]!, out });
          box.lastElementChild!.append(out);
        }
        return box;
      })),
      h('div', { id: 'letter' }),
    );
    this.drawLetter();
  }

  private clay(r: Rng, label: string): HTMLElement {
    const c = () => r.range(9, 30);
    const e = () => r.range(5, 16);
    return h('article', {
      class: 'tablet', 'aria-label': label,
      style: `border-radius:${c()}px ${c()}px ${c()}px ${c()}px / ${e()}px ${e()}px ${e()}px ${e()}px;--tone:${r.range(0, 17)}%;--shift:${r.int(190)}px;--tilt:${r.range(-6, 6) / 10}deg`,
    });
  }

  private drawWord(word: readonly SignId[], kind: Kind, r: Rng, lost: readonly number[] = []): HTMLElement {
    const el = h('span', { class: `word ${kind}` });
    const signs = h('span', { class: 'signs' });
    word.forEach((s, i) => {
      if (lost.includes(i)) {
        signs.append(h('span', { class: 'sign lost', role: 'img', 'aria-label': 'broken away' }));
        return;
      }
      const out = h('span', { class: 'sound' });
      const b = h('button', { class: 'sign', style: `--r:${r.range(-3, 3)}deg`, tabindex: i ? -1 : 0, onclick: () => (lost.length ? this.selectLoose(s) : this.select(word, i, kind)) }, out);
      b.prepend(signSvg(s, true));
      signs.append(b);
      this.drawn.push({ sign: s, el: b, out });
    });
    const out = h('span', { class: 'gloss' });
    el.append(signs, out);
    if (!lost.length) this.drawnWords.push({ word, kind, el, out });
    return el;
  }

  /** A sign from a broken word can be studied, but the word cannot be tested. */
  private selectLoose(s: SignId): void { this.select([s], 0, 'noun'); }

  private drawEntry(e: Entry, r: Rng): HTMLElement {
    const box = h('span', { class: 'entry' }, this.drawWord(e.signs, kindOf(e), r, e.lost));
    if (e.picture) {
      const p = h('span', { class: 'pic', role: 'img', 'aria-label': `picture: ${PICTURE_NAMES[e.picture]}`, title: PICTURE_NAMES[e.picture] });
      p.append(pictureSvg(e.picture, true));
      box.append(p);
    }
    if (e.count !== null) box.append(this.drawNumber(e.count));
    return box;
  }

  private drawNumber(n: number): HTMLElement {
    const out = h('span', { class: 'value' });
    const el = h('span', { class: 'number' });
    el.append(numeral(n, this.dig.base, this.marks), out);
    this.drawnNumbers.push({ n, out });
    return el;
  }

  private drawLetter(): void {
    const spot = this.tablets.querySelector('#letter')!;
    if (!this.opened) {
      spot.replaceChildren(h('div', { class: 'envelope' },
        h('p', {}, 'One tablet is still in its clay envelope. It was the last thing written before the fire, and it has no pictures.'),
        h('button', { class: 'primary', onclick: () => this.openLetter() }, 'Break the envelope')));
      return;
    }
    const r = new Rng(`letter/${this.dig.seed}`);
    const box = this.clay(r, 'The letter');
    box.classList.add('letter');
    for (const clause of this.dig.truth.letter) {
      const row = h('div', { class: 'line' });
      for (const w of clause) {
        const e = h('span', { class: 'entry' }, this.drawWord(w.signs, 'letter', r));
        if (w.count !== null) e.append(this.drawNumber(w.count));
        row.append(e);
      }
      box.append(row);
    }
    spot.replaceChildren(h('h2', {}, 'The letter'), box, h('div', { class: 'verdict' }));
  }

  private openLetter(): void {
    this.opened = true;
    this.openedWith = [...this.stats.keys()].filter((s) => isRead(this.note, s)).length;
    this.drawLetter();
    this.update();
    this.tablets.querySelector('#letter')!.scrollIntoView({ block: 'start', behavior: motion() });
  }

  /** What a word on the letter means to the player right now. */
  private letterGloss(w: { signs: readonly SignId[] }): string | null {
    if (!w.signs.every((s) => isRead(this.note, s))) return null;
    const p = this.pics.get(wordKey(w.signs));
    return p ? PICTURE_NAMES[p.picture] : lookUp(this.dig, this.note, w.signs, 'any')?.label ?? null;
  }

  // ---------------------------------------------------------------- repaint

  private update(): void {
    const { dig, note, focus, hint } = this;
    const lit = focus ? focus.word[focus.index] : undefined;
    const hinted = new Set(hint?.signs ?? []);
    const hintedWord = hint?.word && hint.kind === 'name' ? wordKey(hint.word) : null;
    for (const { sign, el, out } of this.drawn) {
      const text = soundOf(dig, note, sign);
      out.textContent = text;
      el.classList.toggle('lit', sign === lit);
      el.classList.toggle('hinted', hintedWord === null && hinted.has(sign));
      el.setAttribute('aria-label', `sign ${sign + 1}${text ? `, ${text}` : ''}`);
    }
    const key = focus ? wordKey(focus.word) : '';
    for (const { word, kind, el, out } of this.drawnWords) {
      const k = wordKey(word);
      const found = kind === 'letter' ? this.letterGloss({ signs: word }) : kind === 'town' ? lookUp(dig, note, word, 'town')?.label : kind === 'plain' ? lookUp(dig, note, word, 'gloss')?.label : null;
      out.textContent = found ?? '';
      el.classList.toggle('chosen', k === key);
      el.classList.toggle('hinted', k === hintedWord);
    }
    for (const { n, out } of this.drawnNumbers) out.textContent = note.base ? String(valueIn(n, dig.base, note.base)) : '';
    let good = 0;
    for (const { parts, total, out } of this.drawnTotals) {
      const v = (n: number) => valueIn(n, dig.base, note.base ?? 0);
      const ok = note.base !== null && parts.reduce((a, n) => a + v(n), 0) === v(total);
      if (ok) good++;
      out.textContent = note.base === null ? '' : ok ? 'adds up' : `lines give ${parts.reduce((a, n) => a + v(n), 0)}`;
      out.classList.toggle('bad', note.base !== null && !ok);
    }
    this.drawNumbersSlip(good);
    this.checkLetter();
    this.drawBench();
    this.drawStrip();
    this.drawHint();
    this.drawNav();
    this.undoBtn.disabled = !this.past.length;
    this.redoBtn.disabled = !this.future.length;
    this.root.dataset.tab = this.tab;
    this.persist();
  }

  private drawNumbersSlip(good: number): void {
    const { note, dig } = this;
    const all = this.drawnTotals.length;
    const mark = (i: number) => {
      const s = h('span', { class: 'mark' });
      s.append(numeral(dig.base ** i, dig.base, this.marks, false));
      return s;
    };
    const set = (b: number) => this.commit({ ...note, base: Math.min(20, Math.max(2, b)) });
    const solved = good === all;
    this.tablets.querySelector('#numbers')!.replaceChildren(
      h('h2', {}, 'Numbers'),
      h('p', { class: 'scale' },
        mark(0), ' is 1. ', mark(1), ' is ',
        h('span', { class: 'stepper' },
          h('button', { 'aria-label': 'One less', onclick: () => set((note.base ?? 5) - 1) }, '−'),
          h('output', { 'aria-label': 'Value of the second mark' }, note.base === null ? '?' : String(note.base)),
          h('button', { 'aria-label': 'One more', onclick: () => set((note.base ?? 3) + 1) }, '+')),
        ' and ', mark(2), ` is ${note.base === null ? 'that times itself' : note.base ** 2}.`),
      h('p', { class: solved ? 'ok' : '' }, solved
        ? `All ${all} totals add up.`
        : note.base === null
          ? `${plural(all, 'tablet')} ${all === 1 ? 'ends' : 'end'} in a total. Find the value that makes ${all === 1 ? 'it' : 'them'} add up.`
          : `${good} of ${all} totals add up.`),
    );
  }

  private checkLetter(): void {
    if (!this.opened) return;
    const words = this.dig.truth.letter.flat();
    const read = words.filter((w) => this.letterGloss(w) !== null).length;
    const numbers = this.note.base === this.dig.base;
    const verdict = this.tablets.querySelector('.verdict')!;
    if (read < words.length || !numbers) {
      if (this.won) { this.won = false; }
      verdict.replaceChildren(h('p', {}, read < words.length
        ? `${read} of ${words.length} words mean something. A fully sounded word that stays blank is in no list, so one of its signs is wrong.`
        : 'Every word reads, but the number on the letter cannot be trusted until the totals add up.'));
      return;
    }
    const first = !this.won;
    this.won = true;
    const lost = this.dig.worn ? Object.entries(this.dig.truth.townNames).filter(([, w]) => this.dig.truth.letter.flat().some((x) => x.signs.length === w.length && x.signs.every((s, i) => same(this.dig, s, w[i]!)))) : [];
    verdict.replaceChildren(
      h('blockquote', {}, this.dig.truth.translation),
      h('p', {}, `You read it with ${plural(this.hints, 'hint')} in ${plural(Math.max(1, Math.round(this.seconds / 60)), 'minute')}${this.openedWith < this.dig.signCount ? `, and broke the envelope with ${this.openedWith} of ${this.dig.signCount} signs read` : ''}.`),
      ...lost.map(([label, w]) => h('p', {}, `Travellers wrote ${label}. The people who lived there wrote ${cap(spell(this.dig.sounds, w))}.`)),
      h('p', { class: 'row' },
        h('button', { class: 'primary', onclick: () => this.enter({ seed: randomHill(), tier: this.site.tier }) }, 'Dig somewhere new'),
        h('button', { onclick: () => this.copyResult() }, 'Copy result')),
    );
    if (first) {
      this.say('You can read it.');
      this.tab = 'tablets';
      requestAnimationFrame(() => this.tablets.querySelector('#letter')!.scrollIntoView({ block: 'start', behavior: motion() }));
    }
  }

  private async copy(text: string, done: string): Promise<void> {
    try { await navigator.clipboard.writeText(text); this.say(done); } catch { this.say(text); }
  }
  private copyResult(): void {
    void this.copy(`I read the last letter from the ${TIER_INFO[this.site.tier].name.toLowerCase()} at ${this.site.seed}: ${this.dig.signCount} signs, ${plural(this.hints, 'hint')}, ${plural(Math.max(1, Math.round(this.seconds / 60)), 'minute')}.\n${location.href}`, 'Result copied');
  }

  // ---------------------------------------------------------------- bench

  private drawNav(): void {
    const read = [...this.stats.keys()].filter((s) => isRead(this.note, s)).length;
    const tabs: [Tab, string][] = [['tablets', 'Tablets'], ['words', 'Words'], ['grid', `Grid ${read}/${this.dig.signCount}`], ['names', 'Names']];
    const shown = isWide() && this.tab === 'tablets' ? 'grid' : this.tab;
    this.nav.replaceChildren(...tabs.map(([t, label]) =>
      h('button', { class: t === 'tablets' ? 'narrow-only' : '', 'aria-current': (isWide() ? shown : this.tab) === t ? 'page' : null, onclick: () => this.go(t) }, label)));
  }

  private drawBench(): void {
    const keep = this.bench.scrollTop;
    const view = this.tab === 'words' ? this.viewWords() : this.tab === 'names' ? this.viewNames() : this.viewGrid();
    this.bench.replaceChildren(...view);
    this.bench.scrollTop = keep;
  }

  private signButton(s: SignId, cls = 'chip'): HTMLButtonElement {
    const text = soundOf(this.dig, this.note, s);
    const lit = this.focus?.word[this.focus.index] === s;
    const b = h('button', {
      class: `${cls}${lit ? ' lit' : ''}${this.hint?.signs.includes(s) && this.hint.kind !== 'name' ? ' hinted' : ''}`,
      'data-sign': s, draggable: 'true', 'aria-label': `sign ${s + 1}${text ? `, ${text}` : ''}`,
      onclick: () => this.pickSign(s),
      ondragstart: (e: DragEvent) => e.dataTransfer?.setData('text/plain', String(s)),
    });
    b.append(signSvg(s), h('span', { class: 'sound' }, text));
    return b;
  }

  private pickSign(s: SignId): void {
    // Keep the chosen word when the sign is part of it; otherwise look at the sign alone.
    const at = this.focus?.word.indexOf(s) ?? -1;
    if (this.focus && at >= 0) this.select(this.focus.word, at, this.focus.kind);
    else this.select([s], 0, 'noun');
  }

  private viewGrid(): Node[] {
    const { dig, note } = this;
    const last = vowelRow(note);
    const chosen = this.focus?.word[this.focus.index];
    const put = (s: SignId, r: number, c: number) => {
      if (r === last && this.isMedial(s)) { this.say('That sign turns up inside words, and a bare vowel never does.', true); return; }
      this.commit(place(note, s, r, c));
    };
    const head = (axis: 'row' | 'col', i: number) => {
      const names = axis === 'row' ? note.rowNames : note.colNames;
      const n = names[i] ?? null;
      if (axis === 'row' && i === last) return h('th', { scope: 'row', class: 'fixed' }, 'bare');
      const list = axis === 'row' ? dig.sounds.consonants : dig.sounds.vowels;
      const label = n === null ? '?' : list[n]!;
      return h('th', { scope: axis }, h('button', { class: `name${n === null ? '' : ' known'}`, 'aria-label': `${axis === 'row' ? 'Row' : 'Column'} ${i + 1}, ${n === null ? 'not named' : label}`, onclick: () => this.nameLine(axis, i) }, axis === 'row' ? `${label}‑` : `‑${label}`));
    };
    const cell = (r: number, c: number) => {
      const s = signAt(note, r, c);
      const td = h('td', {
        ondragover: (e: DragEvent) => e.preventDefault(),
        ondrop: (e: DragEvent) => {
          e.preventDefault();
          const id = Number(e.dataTransfer?.getData('text/plain'));
          if (this.stats.has(id)) put(id, r, c);
        },
      });
      if (s !== null) td.append(this.signButton(s, 'cell'));
      else td.append(h('button', {
        class: 'cell empty', 'aria-label': `Empty cell, row ${r + 1}, column ${c + 1}`,
        onclick: () => (chosen === undefined ? this.say('Choose a sign first, on a tablet or from the tray.') : put(chosen, r, c)),
      }));
      return td;
    };
    const cols = note.colNames.map((_, i) => i);
    const tray = [...this.stats].filter(([s]) => !note.cells.has(s)).sort((a, b) => b[1].seen - a[1].seen || a[0] - b[0]);
    return [
      h('h2', {}, 'Grid'),
      h('p', { class: 'lead' }, 'Signs in one row share a consonant. Signs in one column share a vowel. You can sort them before you know a single sound.'),
      h('table', { class: 'grid' },
        h('thead', {}, h('tr', {}, h('td', {}), ...cols.map((c) => head('col', c)))),
        h('tbody', {}, ...note.rowNames.map((_, r) => h('tr', { class: r === last ? 'bare' : '' }, head('row', r), ...cols.map((c) => cell(r, c)))))),
      h('h3', {}, tray.length ? 'Not placed yet' : 'Every sign is in the grid'),
      h('div', { class: 'tray' }, ...tray.map(([s]) => this.signButton(s))),
    ];
  }

  private isMedial(s: SignId): boolean {
    const st = this.stats.get(s);
    return !!st && st.seen > st.first;
  }

  private nameLine(axis: 'row' | 'col', i: number): void {
    const { dig, note } = this;
    const names = axis === 'row' ? note.rowNames : note.colNames;
    const list = axis === 'row' ? dig.sounds.consonants : dig.sounds.vowels;
    const what = axis === 'row' ? 'row' : 'column';
    const ax = axis === 'row' ? 0 : 1;
    const holding = (k: number) => [...note.cells].filter(([, at]) => at[ax] === k).map(([s]) => s);
    const act = (m: Move) => { this.dialog.close(); this.attempt(m); };
    const others = names.map((_, k) => k).filter((k) => k !== i && !(axis === 'row' && k === vowelRow(note)) && holding(k).length > 0);
    const peek = (k: number) => { const s = h('span', { class: 'peek' }); s.append(...holding(k).slice(0, 5).map((x) => signSvg(x))); return s; };
    this.sheet(`Name this ${what}`,
      holding(i).length ? peek(i) : h('p', {}, `This ${what} is empty.`),
      h('p', {}, `Which ${axis === 'row' ? 'consonant do' : 'vowel do'} its signs share?`),
      h('div', { class: 'letters' }, ...list.map((x, k) => h('button', {
        class: names[i] === k ? 'on' : names.includes(k) ? 'taken' : '', onclick: () => act(rename(dig, note, axis, i, k)),
      }, x))),
      names.some((x, k) => x !== null && x >= 0 && k !== i) && h('p', { class: 'fine' }, `Dimmed letters already name another ${what}. Choosing one joins the two.`),
      names[i] !== null && h('button', { onclick: () => act(rename(dig, note, axis, i, null)) }, 'Clear the name'),
      holding(i).length > 0 && others.length > 0 && h('div', {}, h('h3', {}, `Same as another ${what}?`),
        ...others.map((k) => h('button', { class: 'join', onclick: () => act(merge(dig, note, axis, i, k)) }, `Join with ${names[k] === null ? `${what} ${k + 1}` : list[names[k]!]!}`, peek(k)))),
    );
  }

  private wordRow(w: WordInfo): HTMLElement {
    const b = h('button', { class: `wordrow${this.focus && wordKey(this.focus.word) === wordKey(w.signs) ? ' chosen' : ''}`, onclick: () => this.select(w.signs, w.signs.length - 1, w.kind) });
    const lit = this.focus?.word[this.focus.index];
    const signs = h('span', { class: 'signs' });
    for (const s of w.signs) {
      const x = h('span', { class: `mini${s === lit ? ' lit' : ''}` });
      x.append(signSvg(s), h('span', { class: 'sound' }, soundOf(this.dig, this.note, s)));
      signs.append(x);
    }
    b.append(signs);
    const uses = h('span', { class: 'uses' });
    for (const u of w.uses) {
      const x = h('span', { class: 'usage', title: `${PICTURE_NAMES[u.picture!]}${u.number ? `, ${u.number}` : ''}` });
      x.append(pictureSvg(u.picture!), u.picture === 'town' ? '' : h('span', {}, u.number || 'no number'));
      uses.append(x);
    }
    b.append(uses);
    return b;
  }

  private viewWords(): Node[] {
    const groups = new Map<string, WordInfo[]>();
    const add = (k: string, w: WordInfo) => groups.set(k, [...(groups.get(k) ?? []), w]);
    for (const w of this.words) {
      if (this.grouping === 'start') add(wordKey(w.signs.slice(0, -1)), w);
      else if (this.grouping === 'end') add(String(w.signs[w.signs.length - 1]), w);
      else for (const p of new Set(w.uses.map((u) => u.picture as string | null)).values()) add(p ?? '', w);
      if (this.grouping === 'picture' && !w.uses.length) add('', w);
    }
    const order = [...groups.entries()].sort((a, b) => b[1].length - a[1].length || a[0].localeCompare(b[0]));
    const shared = order.filter(([, g]) => g.length > 1);
    const single = order.filter(([, g]) => g.length === 1).flatMap(([, g]) => g);
    const opts: [Grouping, string][] = [['start', 'Same beginning'], ['end', 'Same ending'], ['picture', 'Same picture']];
    const caption = (k: string) => (this.grouping === 'picture' ? (k ? cap(PICTURE_NAMES[k as Picture]) : 'No picture') : '');
    return [
      h('h2', {}, 'Words'),
      h('div', { class: 'choice', role: 'group', 'aria-label': 'Sort words by' }, ...opts.map(([g, label]) => h('button', { 'aria-pressed': this.grouping === g, onclick: () => { this.grouping = g; this.bench.scrollTop = 0; this.update(); } }, label))),
      h('p', { class: 'lead' }, {
        start: 'Words that begin alike and end differently may be one word in different forms.',
        end: 'Do words with one ending have a job in common? Compare the pictures and the numbers.',
        picture: 'A picture tells you what the word beside it means, but not how it sounds.',
      }[this.grouping]),
      ...shared.map(([k, g]) => h('div', { class: 'family' }, caption(k) && h('h3', {}, caption(k)), ...g.map((w) => this.wordRow(w)))),
      ...(single.length ? [h('h3', {}, this.grouping === 'picture' ? 'Seen once' : 'On their own'), h('div', { class: 'family loose' }, ...single.map((w) => this.wordRow(w)))] : []),
    ];
  }

  private viewNames(): Node[] {
    const { dig, note, focus } = this;
    const word = focus && focus.word.length > 1 ? focus : null;
    const found = (n: Named, pool: Kind) => this.words.find((w) => w.kind === pool && matches(note, w.signs, n));
    const item = (n: Named, pool: 'town' | 'plain') => {
      const hit = found(n, pool);
      const b = h('button', { class: `entrybtn${hit ? ' found' : ''}`, onclick: () => this.tryName(n, pool) },
        h('span', { class: 'said' }, spell(dig.sounds, n.syllables, '‑')),
        h('span', { class: 'means' }, pool === 'town' ? '' : n.label));
      if (hit) { const s = h('span', { class: 'peek' }); s.append(...hit.signs.map((x) => signSvg(x))); b.append(s); }
      return b;
    };
    const state = h('div', { class: 'testing' });
    if (word) {
      const s = h('span', { class: 'peek big' });
      s.append(...word.word.map((x) => signSvg(x)));
      state.append(s, h('p', {}, word.kind === 'noun' ? 'A picture gives this word’s meaning, but its sound is in neither list. Choose a town or a word with no picture.' : 'Tap the name you think it spells. The grid will say if it cannot be.'));
    } else state.append(h('p', {}, 'Choose a word on a tablet, then tap the name you think it spells.'));
    return [
      h('h2', {}, 'Names'),
      state,
      h('h3', {}, 'Towns'),
      h('p', { class: 'lead' }, dig.worn
        ? 'Travellers listed these a thousand years later. By then people had stopped saying the last vowel, so it is missing. Not every town here is on the tablets.'
        : dig.tier === 1 ? 'Travellers listed these a thousand years later, still spelled as they were said. All of them are on the tablets, beside a walled town.' : 'Travellers listed these a thousand years later, still spelled as they were said. One of them is not on the tablets.'),
      h('div', { class: 'names' }, ...dig.towns.map((n) => item(n, 'town'))),
      h('h3', {}, 'Glossary'),
      h('p', { class: 'lead' }, 'Words that survived in a later tongue. Those on the tablets have no picture beside them. The rest may be in the letter.'),
      h('div', { class: 'names gloss' }, ...dig.glossary.map((n) => item(n, 'plain'))),
    ];
  }

  private tryName(n: Named, pool: 'town' | 'plain'): void {
    const f = this.focus;
    if (!f || f.word.length < 2) { this.say('Choose a word on a tablet first.'); return; }
    if (f.kind === 'noun') { this.say('That word’s picture gives its meaning, but its sound is in neither list.', true); return; }
    if (f.kind === 'town' && pool === 'plain') { this.say('A walled town stands beside that word, so it is a place name.', true); return; }
    if (f.kind === 'plain' && pool === 'town') { this.say('Town names have a walled town beside them. That word has none.', true); return; }
    const before = [...this.stats.keys()].filter((s) => isRead(this.note, s)).length;
    const was = this.note;
    const m = suppose(this.dig, this.note, f.word, n);
    if (m.ok && JSON.stringify(pack(m.next)) === JSON.stringify(pack(was))) {
      this.say(matches(was, f.word, n) ? `It already reads ${n.label}.` : `${n.label} still fits, but it adds nothing until the last sign is in the grid.`);
      return;
    }
    if (!this.attempt(m)) return;
    const gained = [...this.stats.keys()].filter((s) => isRead(this.note, s)).length - before;
    this.say(gained > 0 ? `${cap(spell(this.dig.sounds, n.syllables))} fits. ${plural(gained, 'more sign has a sound', 'more signs have sounds')}.` : `${cap(spell(this.dig.sounds, n.syllables))} fits.`);
  }

  // ---------------------------------------------------------------- dock

  private drawStrip(): void {
    const f = this.focus;
    this.strip.hidden = !f || (this.hint !== null && !isWide());
    if (this.strip.hidden || !f) { this.strip.replaceChildren(); return; }
    const s = f.word[f.index]!;
    const st = this.stats.get(s);
    const sound = soundOf(this.dig, this.note, s);
    const word = h('div', { class: 'strip-word' }, ...f.word.map((x, i) => {
      const b = h('button', { class: `chip${i === f.index ? ' lit' : ''}`, 'aria-label': `sign ${x + 1}`, onclick: () => this.select(f.word, i, f.kind) });
      b.append(signSvg(x), h('span', { class: 'sound' }, soundOf(this.dig, this.note, x)));
      return b;
    }));
    const inside = st ? st.seen - st.first - st.last : 0;
    const where = st ? [st.first && `${st.first} at the start`, inside > 0 && `${inside} inside`, st.last && `${st.last} at the end`].filter(Boolean).join(', ') : 'only in the letter';
    const placed = this.note.cells.has(s) || this.note.pins.has(s);
    this.strip.replaceChildren(
      h('div', { class: 'strip-top' }, word, h('button', { class: 'dismiss', 'aria-label': 'Put this word down', onclick: () => { this.focus = null; this.update(); } }, '×')),
      h('p', { class: 'facts' }, h('b', {}, `Sign ${s + 1}${sound ? `, read ${sound}` : ''}. `), st ? `Seen ${plural(st.seen, 'time')}: ${where}.` : where),
      h('div', { class: 'row' },
        f.word.length > 1 && f.kind !== 'noun' && this.tab !== 'names' && h('button', { onclick: () => this.go('names') }, f.kind === 'town' ? 'Try a town' : 'Try a word'),
        !placed && this.tab !== 'grid' && h('button', { class: 'narrow-only', onclick: () => this.go('grid') }, 'Place in grid'),
        placed && h('button', { onclick: () => this.commit(lift(this.note, s)) }, 'Take out of grid'),
        h('button', { onclick: () => this.find() }, 'Find')),
    );
  }

  /** Step through every place the chosen word, or failing that the sign, was written. */
  private find(): void {
    const f = this.focus;
    if (!f) return;
    const key = wordKey(f.word);
    const spots = f.word.length > 1
      ? this.drawnWords.filter((w) => wordKey(w.word) === key).map((w) => w.el)
      : this.drawn.filter((d) => d.sign === f.word[0]).map((d) => d.el);
    if (!spots.length) return;
    if (this.tab !== 'tablets' && !isWide()) this.go('tablets');
    const el = spots[this.jump++ % spots.length]!;
    el.scrollIntoView({ block: 'center', behavior: motion() });
    pulse(el);
  }

  private flash(s: SignId): void {
    for (const el of this.root.querySelectorAll<HTMLElement>(`[data-sign="${s}"]`)) pulse(el);
  }

  private askHint(): void {
    if (this.won) { this.say('Nothing is left to solve here. You have read the letter.'); return; }
    this.hint = nextHint(this.dig, this.note);
    if (this.hint.kind === 'letter' && this.opened) this.hint = null;
    else this.hints++;
    if (this.hint?.word && this.hint.kind === 'name') {
      const kind = this.words.find((w) => wordKey(w.signs) === wordKey(this.hint!.word!))?.kind ?? 'plain';
      this.focus = { word: this.hint.word, index: 0, kind };
    }
    this.update();
  }

  private drawHint(): void {
    const x = this.hint;
    this.note$.hidden = !x;
    if (!x) { this.note$.replaceChildren(); return; }
    const showable = x.signs.length > 0;
    this.note$.replaceChildren(
      h('p', {}, x.text),
      h('div', { class: 'row' },
        x.apply && h('button', { class: 'primary', onclick: () => { const n = x.apply!(this.note); if (n) this.commit(n); } }, x.kind === 'mistake' ? 'Fix it' : 'Do this step'),
        x.kind === 'letter' && h('button', { class: 'primary', onclick: () => this.toLetter() }, 'Go to the envelope'),
        showable && h('button', { onclick: () => this.showHint(x) }, 'Show me'),
        h('button', { onclick: () => { this.hint = null; this.update(); } }, 'Close')),
    );
  }

  private toLetter(): void {
    this.hint = null;
    this.focus = null;
    this.go('tablets');
    this.tablets.querySelector('#letter')!.scrollIntoView({ block: 'center', behavior: motion() });
  }

  private showHint(x: Hint): void {
    if (x.kind === 'row') {
      this.grouping = 'start';
      this.focus = { word: x.word!, index: x.word!.length - 1, kind: 'noun' };
      this.go('words');
      requestAnimationFrame(() => this.bench.querySelector('.wordrow.chosen')?.scrollIntoView({ block: 'center' }));
      return;
    }
    if (!isWide()) this.go('tablets');
    const el = x.word && x.kind === 'name'
      ? this.drawnWords.find((w) => wordKey(w.word) === wordKey(x.word!))?.el
      : this.drawn.find((d) => x.signs.includes(d.sign))?.el;
    el?.scrollIntoView({ block: 'center', behavior: motion() });
  }

  private say(text: string, bad = false): void {
    clearTimeout(this.toastTimer);
    this.toast.textContent = text;
    this.toast.classList.toggle('bad', bad);
    this.toast.classList.add('up');
    this.toastTimer = window.setTimeout(() => this.toast.classList.remove('up'), Math.max(2600, text.length * 62));
  }

  // ---------------------------------------------------------------- dialogs

  private sheet(title: string, ...kids: (Node | string | false)[]): void {
    this.dialog.replaceChildren(h('div', { class: 'sheet-body' }, h('h2', { tabindex: -1 }, title), ...kids, h('button', { class: 'close', onclick: () => this.dialog.close() }, 'Close')));
    this.dialog.setAttribute('aria-label', title);
    if (!this.dialog.open) this.dialog.showModal();
    this.dialog.querySelector<HTMLElement>('h2')!.focus();
    this.dialog.scrollTop = 0;
  }

  private showMethod(first = false): void {
    save('ventris1:met', true);
    this.sheet(first ? 'Nobody alive can read these' : 'How to read a lost script',
      h('p', {}, 'A palace burned, and the fire baked its clay records hard. The language is gone. The tablets are lists: who, what and how many.'),
      h('ol', { class: 'method' },
        h('li', {}, h('b', {}, 'Count. '), 'Some tablets end in a total. Make the sums work and you know the numbers.'),
        h('li', {}, h('b', {}, 'Compare. '), 'Every sign is one syllable, like ', h('i', {}, 'ka'), ' or ', h('i', {}, 'to'), '. A word changes its last sign for one or many, man or woman. Signs that take turns at the end of one word share a consonant.'),
        h('li', {}, h('b', {}, 'Sort. '), 'Put those signs in one row of the grid. Endings that do the same job share a vowel, so they go in one column. You still don’t know any sounds, and that is fine.'),
        h('li', {}, h('b', {}, 'Name. '), 'A walled town marks a place, and the town names survived. Fit one name and its rows and columns take their sounds, across every tablet at once.'),
        h('li', {}, h('b', {}, 'Read. '), 'Break the envelope on the last tablet and read what they wrote before the fire.')),
      h('p', {}, 'Every dig can be solved by reasoning alone. You never have to guess.'),
      h('p', { class: 'fine' }, 'This is how Alice Kober and Michael Ventris opened Linear B, between 1945 and 1952.'),
      first && h('button', { class: 'primary', onclick: () => this.dialog.close() }, 'Start with the numbers'),
    );
  }

  private showDigs(): void {
    let tier: Tier = this.site.tier;
    const input = h('input', { id: 'hill', type: 'text', maxlength: 40, autocomplete: 'off', placeholder: 'any word or name', 'aria-label': 'Name of the hill' });
    const sizes = h('div', { class: 'sizes', role: 'radiogroup', 'aria-label': 'Size' }, ...([1, 2, 3] as Tier[]).map((t) =>
      h('label', {}, h('input', { type: 'radio', name: 'tier', value: t, checked: t === tier, onchange: () => { tier = t; } }), h('b', {}, TIER_INFO[t].name), h('span', {}, TIER_INFO[t].note))));
    const go = (seed: string) => {
      const clean = cleanSeed(seed);
      if (!clean) { input.focus(); return; }
      this.dialog.close();
      this.enter({ seed: clean, tier });
    };
    this.sheet('Where will you dig?',
      sizes,
      h('form', { class: 'hill', onsubmit: (e: Event) => { e.preventDefault(); go(input.value); } },
        h('label', { for: 'hill' }, 'Name a hill. The same name always hides the same language.'),
        h('div', { class: 'row' }, input, h('button', { class: 'primary', type: 'submit' }, 'Dig'))),
      h('div', { class: 'row' },
        h('button', { onclick: () => go(today()) }, 'Today’s dig'),
        h('button', { onclick: () => go(randomHill()) }, 'Anywhere'),
        h('button', { onclick: () => { this.dialog.close(); void this.copy(location.href, 'Link copied'); } }, 'Copy link to this dig')),
      h('div', { class: 'row' },
        h('button', { onclick: () => this.showMethod() }, 'How to read a lost script'),
        h('button', { onclick: () => { this.dialog.close(); this.restart(); } }, 'Clear my notes here')),
    );
  }

  private restart(): void {
    this.opened = false;
    this.won = false;
    this.hints = 0;
    this.seconds = 0;
    this.drawLetter();
    this.commit(emptyNotebook(this.dig));
    this.say('Notes cleared. Undo brings your grid back.');
  }
}

function kindOf(e: Entry): Kind {
  return e.picture === 'town' ? 'town' : e.picture === null ? 'plain' : 'noun';
}
const cap = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);
const same = (d: Dig, s: SignId, x: { c: number; v: number }) => d.truth.signs[s]!.c === x.c && d.truth.signs[s]!.v === x.v;
const isWide = () => matchMedia('(min-width: 1000px)').matches;
const motion = (): ScrollBehavior => (matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth');
function pulse(el: HTMLElement): void {
  el.classList.remove('pulse');
  void el.offsetWidth;
  el.classList.add('pulse');
}
