import { expect, test, type Page } from '@playwright/test';

// Classic scrollbars, which take room (Windows, most Linux desktops); headless Chromium hides them by default.
test.use({ launchOptions: { args: ['--lang=cs-CZ'], ignoreDefaultArgs: ['--hide-scrollbars'] } });

/** The page's scrollbar goes (the page fits in the window, or something locks its scrolling) or comes back, under an open dialog. */
async function pageScrolls(page: Page, scrolls: boolean) {
  await page.evaluate(scrolls => new Promise(done => {
    document.getElementById('no-scrollbar')?.remove();
    if (!scrolls) document.head.append(Object.assign(document.createElement('style'), { id: 'no-scrollbar', textContent: 'body { overflow: hidden; }' }));
    requestAnimationFrame(() => requestAnimationFrame(done));
  }), scrolls);
}

// The root keeps the room of its scrollbar (shell.css): a dialog centred in the viewport and a panel held to its right edge stay put
// when the page's scrollbar comes and goes, instead of moving by half of it or all of it.
test('a dialog and a side panel keep their place when the page scrollbar comes and goes', async ({ page }) => {
  await page.goto('/?gallery=1#/gallery/layouts');
  for (const [open, name] of [['Otevřít dialog', 'Ukázkový dialog'], ['Otevřít boční panel', 'Ukázkový boční panel']]) {
    await pageScrolls(page, true);
    await page.getByRole('button', { name: open, exact: true }).click();
    const dialog = page.getByRole('dialog', { name });
    await expect(dialog).toBeVisible();
    await expect.poll(() => dialog.evaluate(el => el.getAnimations().filter(a => a.playState === 'running').length)).toBe(0);
    const before = await dialog.boundingBox();
    await pageScrolls(page, false);
    expect(await dialog.boundingBox(), `${name}: the scrollbar went`).toEqual(before);
    await pageScrolls(page, true);
    expect(await dialog.boundingBox(), `${name}: the scrollbar came back`).toEqual(before);
    await page.keyboard.press('Escape');
    await expect(dialog).toBeHidden();
  }
});

/** One pixel of the screen, as rendered: [r, g, b]. */
async function pixel(page: Page, x: number, y: number) {
  const png = (await page.screenshot({ clip: { x, y, width: 1, height: 1 } })).toString('base64');
  return page.evaluate(async png => {
    const image = new Image(); image.src = `data:image/png;base64,${png}`; await image.decode();
    const canvas = Object.assign(document.createElement('canvas'), { width: 1, height: 1 }), context = canvas.getContext('2d')!;
    context.drawImage(image, 0, 0);
    return [...context.getImageData(0, 0, 1, 1).data.slice(0, 3)];
  }, png);
}
/** The root's background, alone or under the backdrop's tone, blended as the screen blends them. */
function rootTone(page: Page, dimmed: boolean) {
  return page.evaluate(dimmed => {
    const context = Object.assign(document.createElement('canvas'), { width: 1, height: 1 }).getContext('2d')!;
    const probe = document.body.appendChild(document.createElement('i'));
    const color = (value: string) => { probe.style.color = value; return getComputedStyle(probe).color; };
    context.fillStyle = color('var(--canvas)'); context.fillRect(0, 0, 1, 1);
    if (dimmed) { context.fillStyle = color('var(--backdrop)'); context.fillRect(0, 0, 1, 1); }
    probe.remove();
    return [...context.getImageData(0, 0, 1, 1).data.slice(0, 3)];
  }, dimmed);
}

// Nothing of the page, nor a backdrop, paints in the scrollbar's room the root keeps: the root's own background dims there with
// the backdrop, so a short page under a dialog shows no bright column at its right edge.
test('a modal dialog dims the scrollbar room of a short page as its backdrop dims the page', async ({ page }) => {
  await page.goto('/?gallery=1#/gallery/layouts');
  await pageScrolls(page, false);
  const room = await page.evaluate(() => innerWidth - 4);
  await page.getByRole('button', { name: 'Otevřít dialog', exact: true }).click();
  const dialog = page.getByRole('dialog', { name: 'Ukázkový dialog' });
  await expect(dialog).toBeVisible();
  await expect.poll(() => dialog.evaluate(el => el.getAnimations({ subtree: true }).filter(a => a.playState === 'running').length)).toBe(0);
  await page.waitForTimeout(400);
  const close = (a: number[], b: number[]) => a.every((value, index) => Math.abs(value - b[index]!) <= 3);
  expect(close(await pixel(page, room, 300), await rootTone(page, true)), 'dimmed under the dialog').toBe(true);
  await page.keyboard.press('Escape');
  await expect(dialog).toBeHidden();
  await page.waitForTimeout(400);
  expect(close(await pixel(page, room, 300), await rootTone(page, false)), 'clear again').toBe(true);
});
