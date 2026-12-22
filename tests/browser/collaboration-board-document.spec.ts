import { randomUUID } from "node:crypto";
import { startEditing, PAGE_TEXT, LIVE_EDITOR } from "./editing";
import { expect, test, type APIRequestContext, type Browser, type BrowserContext, type Page } from "@playwright/test";

// COL2-9 (roadmap 3.0-D „jeden ve wiki a druhý v tabuli“): a page edited in the wiki and from its card on a board at the same time is
// one document. Both editors see each other's typing, end identical, and the draft saved from the board holds both; a board note's text
// (5.4 F3) and a block (F2) two people edit at once are one live document each. Runs against a local Development instance with the
// developer sign-in and the module Boards
// (each context signs in on its own), in the space „COL2 spolupráce“.
process.env.PLAYWRIGHT_NO_COPY_PROMPT = "1";
test.use({ trace: "off", screenshot: "off", video: "off", actionTimeout: 15_000 });
const newContext = (browser: Browser) => browser.newContext({ baseURL: process.env.ATLAS_URL, viewport: { width: 1280, height: 900 } });

const SPACE = "COL2 spolupráce";
const WIKI_EDITOR = LIVE_EDITOR;
const BOARD_EDITOR = "[data-board-page-editor] .tiptap";
let developerSignIn = false;
test.beforeAll(async ({ request }) => {
  const methods = await request.get(`${process.env.ATLAS_URL ?? ""}/api/auth/methods`).then(response => response.ok() ? response.json() : {}).catch(() => ({}));
  developerSignIn = !!(methods as { developerSignIn?: boolean }).developerSignIn;
});
test.beforeEach(() => { test.skip(!developerSignIn, "Requires a local Development instance with the developer sign-in and the module Boards."); });

async function signIn(context: BrowserContext): Promise<Page> {
  const page = await context.newPage();
  await page.goto("/");
  // A local instance's developer may read the wiki in English.
  const search = page.getByRole("button", { name: /^(Hledat ve wiki|Search the wiki)/ });
  const developer = page.getByRole("button", { name: /^(Přihlásit jako vývojář|Sign in as developer)$/ });
  await expect(search.or(developer)).toBeVisible();
  if (await developer.isVisible()) await developer.click();
  await expect(search).toBeVisible();
  return page;
}
async function send(request: APIRequestContext, method: "post" | "put", path: string, data?: unknown) {
  const csrf = await (await request.get("/api/auth/csrf")).json();
  const response = await request[method](path, { data, headers: { "X-CSRF-TOKEN": csrf.token } });
  expect(response.status(), `${method} ${path}: ${await response.text()}`).toBeLessThan(300);
  const text = await response.text();
  return text ? JSON.parse(text) : undefined;
}
async function space(request: APIRequestContext): Promise<string> {
  const spaces = await (await request.get("/api/spaces")).json() as { id: string; name: string }[];
  return spaces.find(item => item.name === SPACE)?.id ?? (await send(request, "post", "/api/spaces", { name: SPACE, icon: "code-xml", color: "green" })).id;
}
const paragraph = (text: string) => ({ type: "paragraph", content: [{ type: "text", text }] });
/** A page of two paragraphs and a board with its card (`display`: "card" or "preview"), plus a note. */
async function seed(request: APIRequestContext, display: "card" | "preview") {
  const spaceId = await space(request);
  const stamp = Date.now().toString(36);
  const page = await send(request, "post", "/api/pages", { spaceId, title: `COL2-9 dokument ${stamp}`, parentId: null, markdown: null,
    contentJson: JSON.stringify({ format: "atlas-rich", version: 1, document: { type: "doc", content: [paragraph("Odstavec wiki."), paragraph("Odstavec tabule.")] } }) }) as { id: string };
  const board = await send(request, "post", `/api/spaces/${spaceId}/boards`, { title: `COL2-9 tabule ${stamp}` }) as { id: string };
  const card = randomUUID(), note = randomUUID();
  await send(request, "post", `/api/boards/${board.id}/operations`, { operationId: randomUUID(), changes: [
    { type: "create", item: { id: card, kind: "page", x: 0, y: 0, width: 320, height: 220, z: 1, targetResourceId: page.id, props: { display } } },
    { type: "create", item: { id: note, kind: "note", x: 400, y: 0, width: 220, height: 180, z: 2, text: "Nákup:", color: "yellow", props: { fontSize: "auto" } } },
  ] });
  return { page: page.id, board: board.id, card, note };
}
async function openBoard(page: Page, boardId: string) {
  await page.goto(`/#/boards/${boardId}`);
  await expect(page.locator("[data-board-surface]")).toBeVisible();
  await expect(page.locator(".vue-flow__node").first()).toBeVisible();
  await page.waitForTimeout(800);
}
async function editInWiki(page: Page, id: string) {
  await page.goto(`/#/pages/${id}`);
  await expect(page.locator(PAGE_TEXT)).toBeVisible();
  await startEditing(page);
}
/**
 * The page edited from the board, editable once its live session is joined (3.6: no „Upravit“). A card: a double-click opens the page's
 * editor over the board. A preview: the first click into its text selects the card, the second enters the text in place, there.
 */
async function editOnBoard(page: Page, cardId: string, display: "card" | "preview") {
  const card = page.locator(`.vue-flow__node[data-id="${cardId}"]`);
  if (display === "card") await card.dblclick();
  else {
    const text = card.locator(".page-preview-content p", { hasText: "Odstavec tabule." });
    await text.click();
    await text.click();
    await expect(card.locator(".board-page-editor:not(.is-entering)")).toBeVisible({ timeout: 20_000 });
  }
  await expect(page.locator(`${BOARD_EDITOR}[contenteditable="true"]`)).toBeVisible({ timeout: 20_000 });
  if (display === "card") await expect(page.locator("[data-board-page-editor-state]")).toHaveText("Změny sdílíte živě", { timeout: 20_000 });
}
/**
 * The caret at the end of the paragraph holding `text`; waits until the editor really has the focus (tiptap focuses in a rAF). Not
 * End: it goes to the end of the visual line, and in a narrow card the paragraph wraps (after „T-“ of „T-hotel“ in DM Sans).
 */
async function caretAfter(page: Page, editor: string, text: string) {
  await page.locator(editor).locator("p", { hasText: text }).first().click();
  await page.evaluate(([selector, wanted]) => {
    type Node = { type: { name: string }; textContent: string; nodeSize: number };
    const view = (document.querySelector(selector) as unknown as { editor: {
      state: { doc: { descendants(visit: (node: Node, pos: number) => boolean): void } };
      commands: { setTextSelection(position: number): boolean } } }).editor;
    let end = -1;
    view.state.doc.descendants((node, pos) => {
      if (end < 0 && node.type.name === "paragraph" && node.textContent.includes(wanted)) end = pos + node.nodeSize - 1;
      return end < 0;
    });
    if (end < 0) throw new Error(`No paragraph holds ${wanted}`);
    view.commands.setTextSelection(end);
  }, [editor, text] as const);
  await page.waitForFunction(selector => document.activeElement === document.querySelector(selector), editor);
  await page.evaluate(() => new Promise(done => requestAnimationFrame(() => requestAnimationFrame(done))));
}
const type = (page: Page, text: string) => page.keyboard.type(text, { delay: 60 });
const textOf = (page: Page, editor: string) => page.evaluate(selector => {
  const view = (document.querySelector(selector) as unknown as { editor?: { state: { doc: { textBetween(a: number, b: number, s: string): string; content: { size: number } } } } }).editor!;
  return view.state.doc.textBetween(0, view.state.doc.content.size, "\n");
}, editor);
const occurrences = (text: string, word: string) => text.split(word).length - 1;

for (const display of ["card", "preview"] as const) {
  test(`COL2-9 the wiki and the board (${display === "card" ? "page card" : "live preview"}) edit one document at once and converge; the board's draft holds both`, async ({ browser }) => {
    test.setTimeout(150_000);
    const [cw, cb] = [await newContext(browser), await newContext(browser)];
    try {
      const [wiki, board] = [await signIn(cw), await signIn(cb)];
      const seeded = await seed(cw.request, display);
      await editInWiki(wiki, seeded.page);
      await openBoard(board, seeded.board);
      await editOnBoard(board, seeded.card, display);

      // Both type at once, each in its own paragraph, a word at a time.
      await caretAfter(wiki, WIKI_EDITOR, "Odstavec wiki.");
      await caretAfter(board, BOARD_EDITOR, "Odstavec tabule.");
      const wikiWords = ["alfa", "bravo", "charlie", "delta"].map(word => ` W-${word}`);
      const boardWords = ["echo", "foxtrot", "golf", "hotel"].map(word => ` T-${word}`);
      await Promise.all([
        (async () => { for (const word of wikiWords) await type(wiki, word); })(),
        (async () => { for (const word of boardWords) await type(board, word); })(),
      ]);
      // A change of focus inside the board (the panel's own controls) keeps the one session: the board goes on typing into it. In place,
      // a press outside ends the editing, so the preview only goes on typing.
      if (display === "card") await board.locator("[data-board-page-editor-state]").click();
      await caretAfter(board, BOARD_EDITOR, "T-hotel");
      await type(board, " T-india");

      // Every word on both screens, once, in the same document.
      for (const word of [...wikiWords, ...boardWords, " T-india"]) {
        await expect.poll(() => textOf(wiki, WIKI_EDITOR), { timeout: 15_000 }).toContain(word.trim());
        await expect.poll(() => textOf(board, BOARD_EDITOR), { timeout: 15_000 }).toContain(word.trim());
      }
      await expect.poll(async () => (await textOf(wiki, WIKI_EDITOR)) === (await textOf(board, BOARD_EDITOR)), { timeout: 15_000 }).toBe(true);
      const shared = await textOf(board, BOARD_EDITOR);
      for (const word of [...wikiWords, ...boardWords]) expect(occurrences(shared, word.trim()), word).toBe(1);

      // The board's editor saves by itself (3.6-B): the stored working revision is that document, with the wiki's words too. The
      // panel says so; in place the preview follows the page.
      if (display === "card") await expect(board.locator("[data-board-page-editor-save]")).toHaveAttribute("data-save-state", "saved", { timeout: 20_000 });
      const storedText = async () => ((await (await cb.request.get(`/api/pages/${seeded.page}`)).json()) as { contentJson: string }).contentJson;
      for (const word of [...wikiWords, ...boardWords, " T-india"]) await expect.poll(storedText, { timeout: 20_000 }).toContain(word.trim());

      // Closed, the board's card follows the page; the wiki keeps editing the same document.
      await board.keyboard.press("Escape");
      await expect(board.locator("[data-board-page-editor]")).toHaveCount(0);
      await caretAfter(wiki, WIKI_EDITOR, "W-delta");
      await type(wiki, " W-echo");
      await expect.poll(() => textOf(wiki, WIKI_EDITOR), { timeout: 10_000 }).toContain("W-echo");
      // The wiki's tab closes right after its last keystrokes: the server stores the tail itself (3.6; campaign 2026-11-05 F3).
      await cw.close();
      await expect.poll(storedText, { timeout: 15_000 }).toContain("W-echo");
    } finally { await cw.close(); await cb.close(); }
  });
}

/** An item's text or block edited in its live document (F2, F3): writable once the session holds it, the caret at its end. */
async function editItem(page: Page, id: string) {
  const node = page.locator(`.vue-flow__node[data-id="${id}"]`);
  await node.dblclick();
  await expect(node.locator(".tiptap[contenteditable='true']")).toBeVisible({ timeout: 20_000 });
  await page.waitForFunction(itemId => {
    const active = document.activeElement as HTMLElement | null;
    return active?.getAttribute("contenteditable") === "true" && active.closest(".vue-flow__node")?.getAttribute("data-id") === itemId;
  }, id, { timeout: 10_000 });
  await page.keyboard.press("End");
}
const editedText = (page: Page, id: string) => page.locator(`.vue-flow__node[data-id="${id}"] .tiptap[contenteditable='true']`).textContent();
type StoredItem = { id: string; text?: string; props?: { block?: unknown } };
const storedItem = async (context: BrowserContext, board: string, id: string) =>
  ((await (await context.request.get(`/api/boards/${board}`)).json()) as { items: StoredItem[] }).items.find(item => item.id === id);

test("COL2-9 F3 a note two people edit at once is one live text: each sees the other's typing, and the board stores both", async ({ browser }) => {
  test.setTimeout(120_000);
  const [ca, cb] = [await newContext(browser), await newContext(browser)];
  try {
    const [a, b] = [await signIn(ca), await signIn(cb)];
    const seeded = await seed(ca.request, "card");
    await openBoard(a, seeded.board); await openBoard(b, seeded.board);
    for (const page of [a, b]) await editItem(page, seeded.note);

    await type(a, " mléko");
    await expect.poll(() => editedText(b, seeded.note), { timeout: 10_000 }).toContain("mléko");
    await type(b, " chléb");
    await expect.poll(() => editedText(a, seeded.note), { timeout: 10_000 }).toContain("chléb");
    // No two versions to tidy up: one document holds both.
    await expect(a.locator("[data-board-text-conflict]")).toHaveCount(0);
    await expect(b.locator("[data-board-text-conflict]")).toHaveCount(0);

    for (const page of [a, b]) await page.keyboard.press("Escape");
    // The server writes the document's Markdown into the note once its last editor left.
    const stored = async () => (await storedItem(ca, seeded.board, seeded.note))?.text ?? "";
    await expect.poll(stored, { timeout: 15_000 }).toContain("chléb");
    expect(occurrences(await stored(), "mléko")).toBe(1);
    expect(occurrences(await stored(), "chléb")).toBe(1);
    for (const page of [a, b]) await expect(page.locator(`.vue-flow__node[data-id="${seeded.note}"]`)).toContainText("mléko", { timeout: 10_000 });
    for (const page of [a, b]) await expect(page.locator(`.vue-flow__node[data-id="${seeded.note}"]`)).toContainText("chléb");
  } finally { await ca.close(); await cb.close(); }
});

test("COL2-9 F2 a code block two people edit at once is one live document: each sees the other's typing, and the board stores both", async ({ browser }) => {
  test.setTimeout(120_000);
  const [ca, cb] = [await newContext(browser), await newContext(browser)];
  try {
    const [a, b] = [await signIn(ca), await signIn(cb)];
    const seeded = await seed(ca.request, "card");
    const block = randomUUID();
    // A web batch that writes a block names its block editor's schema (BoardBlockSchemaGuard): the one the web opens the note's live
    // text with, so the seed also proves the server takes this build's own schema.
    await openBoard(a, seeded.board);
    const joined = a.waitForRequest(request => request.method() === "POST" && /\/items\/[^/]+\/collaboration$/.test(request.url()));
    await editItem(a, seeded.note);
    const schema = ((await joined).postDataJSON() as { schema: unknown }).schema;
    await a.keyboard.press("Escape");
    await send(ca.request, "post", `/api/boards/${seeded.board}/operations`, { operationId: randomUUID(), schema, changes: [
      { type: "create", item: { id: block, kind: "block", x: 0, y: 300, width: 360, height: 200, z: 3,
        props: { block: { type: "codeBlock", attrs: { language: null }, content: [{ type: "text", text: "const a = 1" }] } } } },
    ] });
    // Without it (a tab of an older release) the same batch is refused for a reload.
    const csrf = await (await ca.request.get("/api/auth/csrf")).json() as { token: string };
    const stale = await ca.request.post(`/api/boards/${seeded.board}/operations`, { headers: { "X-CSRF-TOKEN": csrf.token }, data: { operationId: randomUUID(), changes: [
      { type: "set", itemId: block, props: { block: { type: "codeBlock", attrs: { language: null }, content: [{ type: "text", text: "const old = 0" }] } } }] } });
    expect([stale.status(), (await stale.json()).code]).toEqual([409, "schema_mismatch"]);
    await openBoard(a, seeded.board); await openBoard(b, seeded.board);
    for (const page of [a, b]) await editItem(page, block);

    await type(a, " // alfa");
    await expect.poll(() => editedText(b, block), { timeout: 10_000 }).toContain("alfa");
    await type(b, " // bravo");
    await expect.poll(() => editedText(a, block), { timeout: 10_000 }).toContain("bravo");

    for (const page of [a, b]) await page.keyboard.press("Escape");
    const stored = async () => JSON.stringify((await storedItem(ca, seeded.board, block))?.props?.block ?? null);
    await expect.poll(stored, { timeout: 15_000 }).toContain("bravo");
    expect(occurrences(await stored(), "alfa")).toBe(1);
    expect(occurrences(await stored(), "bravo")).toBe(1);
  } finally { await ca.close(); await cb.close(); }
});

/** The first chart's grid in an editor: its rows of cells (charts 2). */
const chartGrid = (page: Page, editor: string) => page.evaluate(selector => {
  type Json = { type?: string; attrs?: { value?: string }; content?: Json[] };
  const view = (document.querySelector(selector) as unknown as { editor?: { getJSON(): Json } }).editor!;
  const find = (node: Json): Json | undefined => node.type === "chart" ? node : node.content?.map(find).find(Boolean);
  return find(view.getJSON())?.content?.map(row => row.content?.map(cell => cell.attrs?.value ?? "") ?? []) ?? null;
}, editor);

// 5.4.2: unfolded inside the item's box the table was cut to two rows, its plot squeezed to a strip, and on a phone drawn at 40 %.
for (const phone of [false, true]) {
  test(`a chart on a board opens its data in a panel of its own size, whole and with every action in reach (${phone ? "phone" : "desktop"})`, async ({ browser }) => {
    test.setTimeout(90_000);
    const size = phone ? { width: 390, height: 844 } : { width: 1280, height: 800 };
    const context = await browser.newContext({ baseURL: process.env.ATLAS_URL, viewport: size, ...phone && { hasTouch: true, isMobile: true } });
    const desk = await newContext(browser);
    try {
      const seeder = await signIn(desk), seeded = await seed(desk.request, "card"), block = randomUUID();
      await openBoard(seeder, seeded.board);
      const joined = seeder.waitForRequest(request => request.method() === "POST" && /\/items\/[^/]+\/collaboration$/.test(request.url()));
      await editItem(seeder, seeded.note);
      const schema = ((await joined).postDataJSON() as { schema: unknown }).schema;
      const content = [["Měsíc", "Kč"], ["Leden", "10"], ["Únor", "20"], ["Březen", "30"]].map(row => ({ type: "chartRow", content: row.map(value => ({ type: "chartCell", attrs: { value } })) }));
      await send(desk.request, "post", `/api/boards/${seeded.board}/operations`, { operationId: randomUUID(), schema, changes: [
        { type: "create", item: { id: block, kind: "block", x: 0, y: 300, width: 480, height: 320, z: 9,
          props: { block: { type: "chart", attrs: { data: { version: 1, title: "Tržby", kind: "bar", source: null, sourceStatus: null } }, content } } } }] });
      const page = await context.newPage();
      await page.goto("/");
      const developer = page.getByRole("button", { name: /^(Přihlásit jako vývojář|Sign in as developer)$/ });
      await developer.click(); await expect(developer).toHaveCount(0);
      await openBoard(page, seeded.board);
      const item = page.locator(`.vue-flow__node[data-id="${block}"]`), panel = page.locator(".md-chart-data-panel:not([data-leaving])");
      // At rest it is the plot alone.
      await expect(item.locator(".md-chart-visual")).toBeVisible();
      await expect(item.locator(".md-chart-data-toggle")).toBeHidden();
      const plot = (await item.locator(".md-chart-visual").boundingBox())!.height;
      const press = (target: ReturnType<Page["locator"]>) => phone ? target.tap() : target.click();
      if (phone) {
        const unlock = page.getByRole("button", { name: /^(Upravit|Edit)$/ }).first();
        if (await unlock.isVisible()) await unlock.tap();
      }
      const box = (await item.boundingBox())!, x = Math.min(box.x + box.width / 2, size.width - 12), y = box.y + box.height / 3;
      if (phone) { await page.touchscreen.tap(x, y); await page.waitForTimeout(700); await page.touchscreen.tap(x, y); await page.waitForTimeout(90); await page.touchscreen.tap(x, y); }
      else await page.mouse.dblclick(x, y);
      await expect(panel.locator("td")).toHaveCount(6);
      await expect(page.locator(".md-table-field")).toHaveCount(1);
      expect((await item.locator(".md-chart-visual").boundingBox())!.height).toBeGreaterThan(plot * .9);
      for (const cell of [panel.locator("th").first(), panel.locator("td").last()]) await expect(cell).toBeInViewport({ ratio: 1 });
      await press(panel.locator("td").nth(1));
      await page.keyboard.press("End"); await page.keyboard.type("5");
      // The toolbar covers no cell and each row of its menus can be pressed.
      const toolbar = panel.locator("[data-testid=table-menu]");
      await expect(toolbar).toBeVisible();
      const bar = (await toolbar.boundingBox())!, head = (await panel.locator("th").first().boundingBox())!;
      expect(bar.y + bar.height).toBeLessThanOrEqual(head.y + 1);
      await press(toolbar.locator(".bb-menu-trigger").nth(1));
      await expect(panel.locator(".bb-table-actions[data-positioned]")).toBeVisible();
      expect(await panel.locator(".bb-table-actions [role=menuitem]").evaluateAll(rows => rows.every(row => {
        const { left, top, width, height } = row.getBoundingClientRect();
        return row.contains(document.elementFromPoint(left + width / 2, top + height / 2));
      }))).toBe(true);
      await press(panel.locator(".bb-table-actions [role=menuitem]").nth(1));
      await expect(panel.locator("th")).toHaveCount(3);
      // Esc closes the panel first, then the editing; the board holds the data.
      await page.keyboard.press("Escape"); await expect(panel).toHaveCount(0);
      await page.keyboard.press("Escape");
      await expect.poll(async () => JSON.stringify((await storedItem(desk, seeded.board, block))?.props?.block ?? null), { timeout: 15_000 }).toContain('"105"');
    } finally { await context.close(); await desk.close(); }
  });
}

test("COL2-9 charts: two people change different cells of one chart at once and both changes stay", async ({ browser }) => {
  test.setTimeout(120_000);
  const [ca, cb] = [await newContext(browser), await newContext(browser)];
  try {
    const [a, b] = [await signIn(ca), await signIn(cb)];
    const rows = (grid: string[][]) => grid.map(row => ({ type: "chartRow", content: row.map(value => ({ type: "chartCell", attrs: { value } })) }));
    const chart = { type: "chart", attrs: { data: { version: 1, title: "Tržby", kind: "bar", source: null, sourceStatus: null } },
      content: rows([["Měsíc", "Kč"], ["Leden", "10"], ["Únor", "20"]]) };
    const { id } = await send(ca.request, "post", "/api/pages", { spaceId: await space(ca.request), title: `COL2-9 graf ${Date.now().toString(36)}`, parentId: null, markdown: null,
      contentJson: JSON.stringify({ format: "atlas-rich", version: 1, plugins: [{ id: "charts", version: 2 }], // A paragraph first: editing starts with a click into the page's first text.
      document: { type: "doc", content: [paragraph("Nad grafem."), chart, paragraph("Pod grafem.")] } }) }) as { id: string };
    for (const page of [a, b]) await editInWiki(page, id);
    // Each unfolds the chart's data, the page's table, and changes a value of another month in it: it is written as it is typed.
    const table = (page: Page) => page.locator(WIKI_EDITOR).locator(".md-chart .md-table-field, [data-md-module=chart] .md-table-field").first();
    for (const page of [a, b]) { await page.locator(WIKI_EDITOR).locator(".md-chart-data-toggle").first().click(); await expect(table(page)).toBeVisible(); }
    // Three clicks take a cell's text, typing replaces it.
    const fill = async (page: Page, row: number, value: string) => {
      await table(page).locator("tr").nth(row).locator("td").nth(1).click({ clickCount: 3 });
      await page.keyboard.type(value);
    };
    await fill(a, 1, "11");
    await fill(b, 2, "22");

    const both = [["Měsíc", "Kč"], ["Leden", "11"], ["Únor", "22"]];
    for (const page of [a, b]) {
      await expect.poll(() => chartGrid(page, WIKI_EDITOR), { timeout: 10_000 }).toEqual(both);
      await expect(table(page).locator("td")).toHaveText(["Leden", "11", "Únor", "22"]);
    }
    // The colleague drags the row a value is being typed in: the caret and a text that is no value yet go along with their row.
    const caretBehind = async (page: Page, row: number) => { await table(page).locator("tr").nth(row).locator("td").nth(1).click(); await page.keyboard.press("End"); };
    await caretBehind(a, 1);
    await table(b).locator("tr").nth(1).locator("td").first().hover();
    // The rails follow the table once its unfolding and the values above have settled.
    await b.waitForTimeout(500);
    const chip = (await table(b).locator('.tt-table-row-chip[data-row-index="1"]').boundingBox())!, last = (await table(b).locator("tr").nth(2).boundingBox())!;
    await b.mouse.move(chip.x + 12, chip.y + 12); await b.mouse.down();
    await b.mouse.move(chip.x + 14, chip.y + 24, { steps: 5 }); await b.mouse.move(chip.x + 14, last.y + last.height - 4, { steps: 8 }); await b.mouse.up();
    await expect(table(a).locator("td")).toHaveText(["Únor", "22", "Leden", "11"]);
    await a.keyboard.type("5ks");
    for (const page of [a, b]) await expect.poll(() => chartGrid(page, WIKI_EDITOR), { timeout: 10_000 }).toEqual([["Měsíc", "Kč"], ["Únor", "22"], ["Leden", "115"]]);
    await expect(table(a).locator("td")).toHaveText(["Únor", "22", "Leden", "115ks"]);
  } finally { await ca.close(); await cb.close(); }
});
