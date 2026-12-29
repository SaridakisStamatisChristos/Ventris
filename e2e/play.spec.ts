import { expect, test, type Page } from '@playwright/test';

const errors: string[] = [];
test.beforeEach(async ({ page }) => {
  errors.length = 0;
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
  await page.addInitScript(() => { if (!location.search) localStorage.setItem('ventris1:met', 'true'); });
});
test.afterEach(() => expect(errors).toEqual([]));

const open = (page: Page, hash: string) => page.goto(`./${hash}`);
const hint = (page: Page) => page.getByRole('button', { name: 'Hint', exact: true });

for (const site of ['shrine/first%20light', 'storehouse/cedar', 'palace/amber']) {
  test(`${site} can be read to the last word`, async ({ page }) => {
    test.slow();
    await open(page, `#${site}`);
    for (let i = 0; i < 120; i++) {
      await hint(page).click();
      const act = page.getByRole('button', { name: /^(Do this step|Fix it)$/ });
      if (!(await act.count())) break;
      await act.click();
    }
    await expect(page.locator('.hint')).toContainText('Break the envelope');
    await page.getByRole('button', { name: 'Go to the envelope' }).click();
    await page.getByRole('button', { name: 'Break the envelope' }).click();
    await expect(page.locator('.verdict blockquote')).toBeVisible();
    await expect(page.locator('.verdict')).toContainText('You read it');
    await page.reload();
    await expect(page.locator('.verdict blockquote')).toBeAttached();
  });
}

test('first visit explains the method, then lets you start', async ({ page }) => {
  await page.goto('./?fresh');
  await expect(page.getByRole('heading', { name: 'Nobody alive can read these' })).toBeInViewport();
  await page.getByRole('button', { name: 'Start with the numbers' }).click();
  await page.getByRole('button', { name: 'One more' }).click();
  await expect(page.locator('#numbers output')).toHaveText('4');
});

test('playing by hand: place, undo, refuse a wrong name, keep notes', async ({ page }) => {
  await open(page, '#shrine/hand');
  const word = page.locator('.tablet .word.town').first();
  await word.locator('.sign').first().click();
  await expect(page.locator('.strip')).toContainText('Seen');

  const signs = await word.locator('.sign').count();
  await page.getByRole('button', { name: 'Try a town' }).click();
  for (const b of await page.locator('.names').first().locator('.entrybtn').all()) {
    const syllables = (await b.locator('.said').innerText()).split('‑').length;
    if (syllables === signs) continue;
    await b.click();
    await expect(page.locator('.toast')).toContainText('syllable');
    break;
  }
  await page.getByRole('navigation').getByRole('button', { name: /^Grid/ }).click();
  const filled = page.locator('.grid .cell:not(.empty)');
  await expect(filled).toHaveCount(0);
  await page.locator('.grid .cell.empty').first().click();
  await expect(filled).toHaveCount(1);
  await page.getByRole('button', { name: 'Row 1, not named' }).click();
  await page.locator('.letters button').first().click();
  await expect(page.locator('.grid tbody .name').first()).toHaveClass(/known/);
  await page.reload();
  await page.getByRole('navigation').getByRole('button', { name: /^Grid/ }).click();
  await expect(filled).toHaveCount(1);
  await page.locator('.tray .chip').first().click();
  await page.locator('.grid .cell.empty').first().click();
  await expect(filled).toHaveCount(2);
  await page.getByRole('button', { name: 'Undo' }).click();
  await expect(filled).toHaveCount(1);
});

test('choosing a new hill changes the language and the link', async ({ page }) => {
  await open(page, '#shrine/one');
  await page.getByRole('button', { name: 'Digs' }).click();
  await page.getByText('Storehouse', { exact: true }).click();
  await page.getByLabel('Name of the hill').fill('  Ναυπλιο  ');
  await page.getByRole('button', { name: 'Dig', exact: true }).click();
  await expect(page.locator('.site')).toHaveText('Storehouse at ναυπλιο');
  expect(new URL(page.url()).hash).toBe(`#storehouse/${encodeURIComponent('ναυπλιο')}`);
});

test('nothing spills off the screen', async ({ page }) => {
  await open(page, '#palace/wide');
  const over = () => page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
  expect(await over()).toBeLessThanOrEqual(0);
  for (const t of ['Words', 'Grid', 'Names']) {
    await page.getByRole('navigation').getByRole('button', { name: new RegExp(`^${t}`) }).click();
    expect(await over()).toBeLessThanOrEqual(0);
  }
});
