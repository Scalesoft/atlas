import { expect, test, type Page } from "@playwright/test";

// Mermaid draws in a frame of its own (src/Atlas.Markdown/src/plugins/diagrams/frame.ts): a sandboxed frame with an opaque origin,
// which Chrome runs in a process of its own. In the page, a flowchart of 400 nodes held the main thread for 1.2 s when the page
// opened and 2.1 s after each typing pause; in the frame no task of the page's takes more than about 100 ms (Chrome, 2026-12-13).
// Chrome keeps no HTTP cache for the frame's opaque origin, so the page fetches Mermaid's bundle (into its own cache: once) and hands
// the bytes over; the next opening takes it from the cache and still draws off the main thread.
// Creates one page and trashes it afterwards.
// The full Chromium: Playwright's default headless shell keeps a sandboxed frame in the page's process, as an old browser would.
test.use({ trace: "off", screenshot: "off", video: "off", channel: "chromium" });
const username = process.env.ATLAS_E2E_USER ?? "browser-admin", password = process.env.ATLAS_E2E_PASSWORD;
test.skip(!password || process.env.ATLAS_E2E_ALLOW_COLLAB !== "1",
  "Requires an isolated installed acceptance database, ATLAS_E2E_PASSWORD and explicit ATLAS_E2E_ALLOW_COLLAB=1.");

/** The longest task of the page's main thread allowed while a large diagram draws: the app's own tasks stay below it, Mermaid's never did. */
const LONG_TASK_BUDGET_MS = 400;

/** A flowchart of 400 nodes: a chain, and from every fourth node a labelled branch seven nodes on (gesturePerformance.test.ts). */
function flowchart(nodes: number) {
  const lines = ["flowchart TD"];
  for (let i = 1; i < nodes; i++) lines.push(`  N${i - 1}[Krok ${i - 1}] --> N${i}`);
  for (let i = 0; i + 7 < nodes; i += 4) lines.push(`  N${i} -->|ano| N${i + 7}`);
  return lines.join("\n");
}

const drawing = (page: Page) => page.waitForFunction(() => !!document.querySelector(".md-diagram-drawing")?.shadowRoot?.querySelector(".stage > svg:not([data-leaving])"), null, { timeout: 60_000 });
const longTasks = (page: Page) => page.evaluate(() => (window as unknown as { longTasks: number[] }).longTasks.splice(0));

test("a diagram of 400 nodes draws in its frame without holding the page's main thread", async ({ browser }) => {
  test.setTimeout(180_000);
  const context = await browser.newContext();
  await context.addInitScript(() => {
    const tasks: number[] = (window as unknown as { longTasks: number[] }).longTasks = [];
    new PerformanceObserver(list => { for (const entry of list.getEntries()) tasks.push(Math.round(entry.duration)); }).observe({ type: "longtask", buffered: true });
  });
  const page = await context.newPage();
  let headers: Record<string, string> = {};
  let fixture: string | undefined;
  try {
    await page.goto("/");
    await page.getByLabel("Uživatelské jméno", { exact: true }).fill(username);
    await page.getByLabel("Heslo", { exact: true }).fill(password!);
    await page.getByRole("button", { name: "Přihlásit se", exact: true }).click();
    await expect(page.getByRole("button", { name: /^Hledat ve wiki/ })).toBeVisible();
    headers = { "X-CSRF-TOKEN": (await (await context.request.get("/api/auth/csrf")).json()).token };
    const spaces: { id: string; role: string }[] = await (await context.request.get("/api/spaces")).json();
    const space = spaces.find(item => item.role === "Admin");
    expect(space, "The account must administer a space.").toBeTruthy();
    const contentJson = JSON.stringify({ format: "atlas-rich", version: 1, plugins: [{ id: "diagrams", version: 4 }], document: { type: "doc", content: [
      { type: "diagram", attrs: { data: { version: 1, caption: "Velký tok" } }, content: [{ type: "text", text: flowchart(400) }] },
    ] } });
    const created = await context.request.post("/api/pages", { headers, data: { spaceId: space!.id, parentId: null, title: `Diagram v rámci ${Date.now()}`, contentJson, markdown: null } });
    expect(created.ok(), await created.text()).toBe(true);
    fixture = (await created.json()).id;

    await longTasks(page);
    await page.goto(`/#/pages/${fixture}`);
    await drawing(page);
    // Its parts reach the page as the drawing does (drawing.ts), and they arrive from the frame.
    await expect(page.locator(".md-diagram-drawing").first()).toHaveAttribute("aria-label", "Velký tok");
    await expect(page.locator("iframe.md-diagram-frame")).toHaveAttribute("sandbox", "allow-scripts");
    await page.waitForTimeout(500);
    expect(Math.max(0, ...await longTasks(page)), "the page's longest task while the diagram drew (ms)").toBeLessThan(LONG_TASK_BUDGET_MS);
    /** What the page's fetch of Mermaid's bundle took from the network (0: from its HTTP cache). */
    const bundleTransfer = () => page.evaluate(() => (performance.getEntriesByType("resource") as PerformanceResourceTiming[])
      .filter(entry => /mermaid-standalone-[\w-]+\.js$/.test(entry.name)).map(entry => entry.transferSize));
    expect((await bundleTransfer())[0], "the first opening downloads Mermaid's bundle once").toBeGreaterThan(500_000);

    // Opened again: the bundle comes from the page's cache, and drawing still holds no long task.
    await page.reload();
    await drawing(page);
    await page.waitForTimeout(500);
    expect(Math.max(0, ...await longTasks(page)), "the page's longest task while the diagram drew again (ms)").toBeLessThan(LONG_TASK_BUDGET_MS);
    expect(await bundleTransfer(), "the second opening takes Mermaid's bundle from the cache").toEqual([0]);
  } finally {
    if (fixture) {
      const current = await (await context.request.get(`/api/pages/${fixture}`)).json();
      const tree = await (await context.request.get(`/api/spaces/${current.spaceId}/tree`)).json();
      await context.request.post(`/api/pages/${fixture}/trash`, { headers, data: { expectedVersion: current.version, expectedTreeVersion: tree.version, includeSubtree: false } });
    }
    await context.close();
  }
});
