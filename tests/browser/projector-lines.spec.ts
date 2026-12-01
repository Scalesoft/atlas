import { expect, test } from "@playwright/test";
import { block, createPage, createSpace, ensureEditing, login, openPage, partyOf, requirementNode, requirements, saveDraft, skipReason, stateOf, stories, summaryNode } from "./projector-helpers";

// 5.3 requirement lines (docs/projector-interactions-5.3.md): one pass through the lines a PM writes, mouse and keyboard as a person would. A dependency
// typed into „Závisí na“ (Enter takes the offered requirement), „blokováno“ from the state chip (the „Blokováno“ line takes the keys: who, Tab, what,
// Enter), and „Kdo“ rewritten in its line. What the page stores is today's shape: the dependency line's links, the history record „Blokováno: kdo — co“
// and the heading's party (the server reads them back).
test.use({ trace: "off", screenshot: "off", video: "off", actionTimeout: 15_000 });
test.skip(!stories, skipReason);

test("řádky požadavku: přidat závislost, zablokovat, změnit Kdo", async ({ browser }) => {
  test.setTimeout(180_000);
  const context = await browser.newContext({ baseURL: process.env.ATLAS_URL, viewport: { width: 1440, height: 900 } });
  try {
    const page = await login(context);
    const spaceId = await createSpace(context, "Řádky požadavků");
    const target = await createPage(context, spaceId, "Nasazení s řádky", summaryNode(),
      ...requirementNode({ title: "Server pro portál", key: "portal.server", direction: "inbound", party: "IT nemocnice", state: "done" }),
      ...requirementNode({ title: "SSL certifikát", key: "portal.ssl", direction: "inbound", party: "IT nemocnice", state: "in_progress" }),
      ...requirementNode({ title: "Instalace portálu", key: "portal.install", party: "Tým nasazení" }));
    await openPage(page, target.id);
    await ensureEditing(page);
    const install = block(page, "Instalace portálu"), ssl = block(page, "SSL certifikát");

    // Závisí na: the „+“ at the heading's end (shown on hover) offers what is not there; the line comes with the keys in its field.
    await install.hover();
    await install.locator(".rq-add").click();
    await page.getByRole("menuitem", { name: "Závisí na" }).click();
    const field = page.getByRole("combobox", { name: "Závisí na: přidat požadavek" });
    await expect(field).toBeFocused();
    await page.keyboard.type("ssl");
    await expect(page.getByRole("option", { name: /^SSL certifikát/ })).toBeVisible();
    await page.keyboard.press("Enter");
    // The link is the document's dependency line now, with the requirement's state; the field keeps the keys for the next one.
    const line = install.locator("xpath=following-sibling::p[@data-dependencies][1]");
    await expect(line.locator("[data-page-reference]")).toHaveText(["SSL certifikát"]);
    await expect(page.getByRole("combobox", { name: "Závisí na: přidat požadavek" })).toBeFocused();
    // Seen from the other side: „Blokuje“ under SSL certifikát.
    await expect(ssl.locator("xpath=following-sibling::div[contains(@class, 'rq-line--blocks')][1]")).toContainText("Instalace portálu");
    await page.keyboard.press("Escape");

    // Blokováno: the state chip's „blokováno“ starts the line, the keys in „kdo“; Tab goes to „co“, Enter saves it into the history.
    await stateOf(ssl).click();
    await page.locator('[data-state-option="blocked"]').click();
    const who = page.getByRole("combobox", { name: "Kdo blokuje" });
    await expect(who).toBeFocused();
    await page.keyboard.type("Dodavatel certifikátů");
    await page.keyboard.press("Escape"); // the names offered close, the typed text stays (R4: any text)
    await page.keyboard.press("Tab");
    await page.keyboard.type("objednávka čeká na podpis");
    await page.keyboard.press("Enter");
    await expect(ssl.locator('[data-rq-chip="blocker"]')).toHaveText("blokováno: Dodavatel certifikátů");
    await expect(ssl.locator("xpath=following-sibling::div[contains(@class, 'rq-line--blocked')][1]")).toContainText("Dodavatel certifikátů — objednávka čeká na podpis");

    // Kdo: a click on the name makes it the party field; typed over, Enter saves it.
    await partyOf(install).locator(".rq-party-name").click();
    const party = page.getByRole("combobox", { name: "Kdo" });
    await expect(party).toBeFocused();
    await party.fill("");
    await page.keyboard.type("Externí dodavatel");
    await page.keyboard.press("Escape");
    await page.keyboard.press("Enter");
    await expect(partyOf(install)).toHaveText("Externí dodavatel");

    // The page keeps today's shape; the server reads all three back.
    await saveDraft(page);
    await expect.poll(async () => {
      const data = await requirements(context, target.id), get = (key: string) => data.blocks.find(item => item.key === key);
      return [get("portal.install")?.requires.join(","), get("portal.install")?.party, get("portal.ssl")?.state];
    }).toEqual(["portal.ssl", "Externí dodavatel", "blocked"]);
  } finally {
    await context.close();
  }
});
