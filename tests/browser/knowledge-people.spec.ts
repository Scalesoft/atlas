import { test, expect } from '@playwright/test';

test.use({ trace: 'off', screenshot: 'off', video: 'off' });

// Znalosti 5.3 (docs/atlas-5.3-plan.md §4): knowledge recorded for a person is found by another spelling of its topic, in Ctrl K's group
// „Znalosti · téma“ (Enter opens the person dock with why they match) and in Knihovna → Lidé.
test('a person found by knowledge opens in the person dock from Ctrl K and shows in Knihovna → Lidé', async ({ page, context }) => {
  test.skip(process.env.ATLAS_E2E_ALLOW_COLLAB !== '1', 'Requires the isolated initialized acceptance wiki.');
  await page.goto('/');
  await page.getByLabel('Uživatelské jméno', { exact: true }).fill(process.env.ATLAS_E2E_USER ?? 'browser-admin');
  await page.getByLabel('Heslo', { exact: true }).evaluate((element, value) => {
    (element as HTMLInputElement).value = value!;
    element.dispatchEvent(new Event('input', { bubbles: true }));
  }, process.env.ATLAS_E2E_PASSWORD);
  await page.getByRole('button', { name: 'Přihlásit se', exact: true }).click();
  await expect(page.getByRole('button', { name: /^Hledat ve wiki/ })).toBeVisible();
  const csrf = await (await context.request.get('/api/auth/csrf')).json();
  const headers = { 'X-CSRF-TOKEN': csrf.token };
  const marker = `zn${Date.now().toString(36)}`;
  const name = `Znalec ${marker}`, email = `${marker}@example.test`;
  const created = await context.request.post('/api/objects', { headers, data: { typeId: 'atlas.contact', scope: 'wiki', data: { name, emails: [email] } } });
  expect(created.status(), await created.text()).toBeLessThan(300);
  const contact = await created.json();
  try {
    const saved = await context.request.put(`/api/contacts/${contact.id}/skills/batch`, { headers, data: { items: [{ topic: `C# ${marker}`, level: 4, visibility: 'signed' }] } });
    expect(saved.status(), await saved.text()).toBeLessThan(300);

    // Ctrl K: „Csharp“ names the topic C# (the composite key); its people are a group of their own.
    await page.keyboard.press('Control+k');
    const search = page.getByRole('dialog', { name: 'Hledat ve wiki', exact: true });
    await search.getByRole('combobox', { name: /^Hledat ve wiki – / }).fill(`Csharp ${marker}`);
    const group = search.locator('#search-results .search-group[data-kind="skills"]');
    await expect(group).toHaveAttribute('aria-label', `Znalosti · C# ${marker}`);
    const row = group.locator('[data-search-knowledge]').filter({ hasText: name });
    await expect(row).toHaveAttribute('aria-selected', 'true');
    await page.keyboard.press('Enter');

    // The person dock beside Knihovna, the focus inside it, why the person matches and E-mail as a mailto link.
    await expect(search).toBeHidden();
    const dock = page.locator('.workspace-panel');
    const person = dock.locator('[data-person-knowledge]');
    await expect(person.locator('[data-person-match]')).toContainText(`C# ${marker}`);
    await expect.poll(() => dock.evaluate(panel => panel.contains(document.activeElement))).toBe(true);
    await expect(person.getByRole('link', { name: 'E-mail', exact: true })).toHaveAttribute('href', `mailto:${email}`);

    // Esc closes the dock (the focus is in it); then Knihovna → Lidé: the same topic by its own name lists the person.
    await page.keyboard.press('Escape');
    await expect(dock).toBeHidden();
    await page.getByRole('button', { name: 'Knihovna', exact: true }).click();
    await page.getByRole('navigation', { name: 'Části knihovny' }).getByRole('link', { name: 'Lidé', exact: true }).click();
    await expect(page).toHaveURL(/#\/library\/people$/);
    await page.locator('input[data-contact-search]').fill(`C# ${marker}`);
    await expect(page.locator('[data-people-results] [data-person]').filter({ hasText: name })).toBeVisible();
  } finally {
    await context.request.delete(`/api/objects/${contact.id}`, { headers });
  }
});
