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
