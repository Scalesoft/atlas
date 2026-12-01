import { expect, test } from "@playwright/test";
import { expectSaved } from "./editing";
import { blocksOfContent, createPage, createSpace, heading, login, openPage, readPage, requirementNode, skipReason, stories, summaryNode, summaryOf } from "./projector-helpers";

// The requirements Kanban (Atlas 5.3, plan § 7c): level K of the overview draws the page's requirement headings as a board; a card moved there
// writes the heading's state, which the saved document then holds. One pass through the real editor, SignalR and the server.
test.use({ trace: "off", screenshot: "off", video: "off", actionTimeout: 15_000 });
test.skip(!stories, skipReason);

test("Kanban: přepnout na K, přesunout kartu a stav je v dokumentu", async ({ browser }) => {
  test.setTimeout(120_000);
  const context = await browser.newContext({ baseURL: process.env.ATLAS_URL, viewport: { width: 1920, height: 1000 } });
  try {
    const page = await login(context);
    const spaceId = await createSpace(context, `Kanban ${Date.now().toString(36)}`);
    const target = await createPage(context, spaceId, "Nasazení na Kanbanu", summaryNode(), heading("Portál pacienta"),
      ...requirementNode({ title: "SSL certifikát", key: "kb-ssl", direction: "inbound", state: "waiting_for_input", party: "IT nemocnice" }, 3),
      ...requirementNode({ title: "Reverzní proxy", key: "kb-proxy", state: "in_progress" }, 3),
      ...requirementNode({ title: "Instalace portálu", key: "kb-install" }, 3));
    await openPage(page, target.id);

    // The fourth step of the Detail slider; the document hides the requirement sections and the card draws the board.
    await summaryOf(page).locator('[data-requirement-density-switch] [title="Kanban podle stavu"]').click();
    const board = summaryOf(page).locator("[data-kanban]");
    await expect(board).toBeVisible();
    // Wide even beside the page's dock: all five columns side by side (one column at a time is the narrow board's).
    await expect(board).not.toHaveAttribute("data-narrow", "true");
    await expect(board.locator('[data-kb-cell$="|in_progress"] [data-kb-key="kb-proxy"]')).toBeVisible();
    await expect(page.locator(".ProseMirror > h3", { hasText: "Reverzní proxy" })).toBeHidden();

    // Alt+→ on a card: the next column, Hotovo; the live region reads where it went.
    await board.locator('[data-kb-key="kb-proxy"] [data-kb-title]').focus();
    await page.keyboard.press("Alt+ArrowRight");
    await expect(board.locator('[data-kb-cell$="|done"] [data-kb-key="kb-proxy"]')).toBeVisible();
    await expect(board.locator("[data-kb-said]")).toHaveText("„Reverzní proxy“ je ve sloupci Hotovo.");
    await expect(board.locator('[data-kb-key="kb-proxy"] [data-kb-title]')).toBeFocused();

    await expectSaved(page);
    const saved = blocksOfContent(await readPage(context, target.id));
    expect(saved.find(item => item.attrs.headingId === "kb-proxy")?.attrs.state).toBe("done");
    expect(saved.find(item => item.attrs.headingId === "kb-install")?.attrs.state).toBe("planned");
  } finally {
    await context.close();
  }
});
