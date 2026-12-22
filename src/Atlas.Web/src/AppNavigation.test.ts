import { afterEach, beforeAll, beforeEach, describe, expect, it, onTestFinished, vi } from "vitest";
import { defineComponent, h, onMounted } from "vue";
import { flushPromises, type VueWrapper } from "@vue/test-utils";
import { toast } from "vue-sonner";
import { emptyDocument } from "./document";
import { leaveTitle, titleText, typeTitle } from "./testing/documentTitle";
import { jsonResponse as response, loadPageChrome, memoryStorage, mountApp, quietRoutes, resetBrowser, routedFetch, sessionRoutes, type Route } from "./testing/appHarness";

/*
 * Going from one view to another: the reader's last step wins, a failure is said where it belongs (the view that did not load, a toast for
 * an operation, the page's header only for its own saving), and an address the shell refuses is replaced and explained.
 */
vi.mock("./components/DocumentEditor.vue", () => ({ __esModule: true, default: defineComponent({
  props: ["value", "readonly"], emits: ["ready", "change", "collaborationStatus"],
  setup(_props, { emit, expose }) {
    expose({ focus: () => true, capture: () => ({ contentJson: "{}", markdown: "", collaborationGeneration: "generation-1" }), navigateToHeading: vi.fn(), selectionActions: () => [] });
    onMounted(() => { emit("ready"); emit("collaborationStatus", { enabled: true, canSave: true }); });
    return () => h("div", { class: "edit-content" });
  },
}) }));
const page = (id: string, title: string) => ({ id, spaceId: "space-1", parentId: null, title, version: 1, isPublished: true, publishedVersion: 1,
  contentJson: JSON.stringify(emptyDocument()), activeFrom: "2026-01-01T08:00:00Z", canEdit: true });
let pages = [page("page-1", "První článek"), page("page-2", "Druhý článek")];
let role = "Writer";
const site: Route = (path, init) => {
  if (path === "/api/auth/me") return response({ id: "user-1", username: "writer", displayName: "Writer", isWikiAdmin: false, appearance: { layout: "connected", accent: "blue", mode: "system" } });
  if (path === "/api/spaces") return response([{ id: "space-1", name: "Engineering", role, icon: "book", color: "blue", pinned: true }]);
  if (path === "/api/spaces/space-1/tree") return response({ spaceId: "space-1", version: 1, items: pages });
  if (path.startsWith("/api/spaces/space-1/contents")) return response({ items: [], summary: { types: {}, relations: {} }, nextCursor: null });
  const one = path.match(/^\/api\/pages\/([\w-]+)$/);
  const found = pages.find(item => item.id === one?.[1]);
  if (one && !init?.method) return found ? response(found) : response({ title: "Nenalezeno" }, 404);
};
let wrapper: VueWrapper | undefined;
const settle = async () => { await flushPromises(); await vi.dynamicImportSettled(); await flushPromises(); };
beforeAll(async () => { await Promise.all([import("./App.vue"), loadPageChrome(), import("./components/PageHistoryPanel.vue")]); }, 60_000);
beforeEach(() => { pages = [page("page-1", "První článek"), page("page-2", "Druhý článek")]; role = "Writer"; vi.stubGlobal("localStorage", memoryStorage().storage); });
afterEach(async () => { await vi.dynamicImportSettled(); wrapper?.unmount(); wrapper = undefined; resetBrowser(); });
async function start(url = "/#/pages/page-1", own?: Route) {
  wrapper = mountApp({ url, fetch: routedFetch(own, site, sessionRoutes, quietRoutes) });
  await settle();
  return wrapper;
}
const row = (id: string) => document.querySelector<HTMLElement>(`.tree-page[data-tree-item="${id}"]`)!;
const go = async (hash: string) => { history.pushState(null, "", hash); window.dispatchEvent(new PopStateEvent("popstate")); await settle(); };

describe("the reader's last step wins", () => {
  it("stays on the open page when its row is clicked again while another page still loads (FE-3)", async () => {
    let arrive!: (answer: Response) => void;
    const app = await start("/#/pages/page-1", path => path === "/api/pages/page-2" ? new Promise(resolve => { arrive = resolve; }) : undefined);
    row("page-2").click();
    await settle();
    expect(app.get(".workspace-bar").attributes("aria-busy")).toBe("true");
    row("page-1").click();
    await settle();
    expect(app.get(".workspace-bar").attributes("aria-busy")).toBe("false");
    arrive(response(pages[1]));
    await settle();
    expect(titleText(app.element)).toBe("První článek");
    expect(location.hash).toBe("#/pages/page-1");
  });
});

describe("a failure is said where it belongs", () => {
  const failed = () => response({ detail: "Server neodpověděl." }, 500);

  it("clears a view's error once the reader goes on (SHELL-5)", async () => {
    const app = await start("/?authError=external#/");
    expect(app.get(".global-notice").text()).toContain("Externí přihlášení");
    await app.get('[data-library-tab="recent"]').trigger("click"); await settle();
    expect(app.find(".global-notice").exists()).toBe(false);
  });

  it("says in the space's place that its contents did not load, and loads them on retry (SHELL-6, FE-8)", async () => {
    let trees = 0;
    const app = await start("/#/spaces/space-1", path => path === "/api/spaces/space-1/tree" && ++trees < 3 ? failed() : undefined);
    expect(app.get(".space-overview .error-state").text()).toContain("Obsah prostoru se nepodařilo načíst");
    expect(app.find(".global-notice").exists()).toBe(false);
    for (let retry = 0; retry < 3 && app.find(".space-overview .error-state").exists(); retry++) {
      await app.get(".space-overview .error-state button").trigger("click"); await settle();
    }
    expect(app.find(".space-overview .error-state").exists()).toBe(false);
    expect(row("page-1")).not.toBeNull();
  });

  it("opens a page that failed to load as an error with a retry at its own address (SHELL-6)", async () => {
    let reads = 0;
    const app = await start("/#/library/recent", path => path === "/api/pages/page-2" && ++reads === 1 ? failed() : undefined);
    await go("#/pages/page-2");
    expect(app.get("[data-page-failed]").text()).toContain("Server neodpověděl.");
    expect(location.hash).toBe("#/pages/page-2");
    await app.get("[data-page-failed] button").trigger("click"); await settle();
    expect(titleText(app.element)).toBe("Druhý článek");
    expect(location.hash).toBe("#/pages/page-2");
  });

  // The tree is only the sidebar's: the page itself is here (FE-8's sibling in openPage).
  it("keeps a page that opened when only its space's tree does not load", async () => {
    const app = await start("/#/pages/page-1", path => path === "/api/spaces/space-1/tree" ? failed() : undefined);
    expect(titleText(app.element)).toBe("První článek");
    expect(app.get(".document-status-text").text()).not.toContain("Server neodpověděl.");
    expect(document.querySelector(".sidebar-space-retry")).not.toBeNull();
  });

  it("keeps the open page, whose text may not be saved yet, when another one fails to load, and says so in a toast", async () => {
    const error = vi.spyOn(toast, "error");
    const app = await start("/#/pages/page-1", path => path === "/api/pages/page-2" ? failed() : undefined);
    row("page-2").click(); await settle();
    expect(titleText(app.element)).toBe("První článek");
    expect(location.hash).toBe("#/pages/page-1");
    expect(error).toHaveBeenCalledWith("Stránku se nepodařilo otevřít: Server neodpověděl.", expect.anything());
    expect(app.get(".document-status-text").text()).not.toContain("Server neodpověděl.");
  });
});

describe("Back with something over the whole view (SHELL-2)", () => {
  /** jsdom has no Navigation API: the entry the browser would be at, told before each step of the history. */
  function trackHistory(at: number) {
    const navigation = Object.assign(new EventTarget(), { currentEntry: { index: at, url: location.href } }), go = history.go.bind(history);
    let taken: number | undefined;
    vi.stubGlobal("navigation", navigation);
    vi.spyOn(history, "go").mockImplementation(steps => { navigation.currentEntry.url = location.href; taken = steps; go(steps); });
    // Before the shell mounts, so its listener hears of the entry first, as in a browser.
    const told = () => {
      if (taken === undefined) return;
      const from = navigation.currentEntry;
      navigation.currentEntry = { index: from.index + taken, url: location.href };
      taken = undefined;
      navigation.dispatchEvent(Object.assign(new Event("currententrychange"), { from, navigationType: "traverse" }));
    };
    window.addEventListener("popstate", told, true);
    onTestFinished(() => window.removeEventListener("popstate", told, true));
  }
  const back = async () => { history.go(-1); await new Promise(resolve => setTimeout(resolve, 60)); await settle(); };

  it("closes the history dialog first and stays on the page; the next Back leaves it", async () => {
    trackHistory(1);
    const app = await start("/#/pages/page-1", path => path.startsWith("/api/pages/page-2/history") ? response({ items: [], currentVersion: 1, nextCursor: null }) : undefined);
    row("page-2").click(); await settle();
    await app.get(".history-entry").trigger("click"); await settle();
    expect(document.querySelector("dialog[open]")).not.toBeNull();
    await back();
    expect(document.querySelector("dialog[open]")).toBeNull();
    expect(location.hash).toBe("#/pages/page-2");
    expect(titleText(app.element)).toBe("Druhý článek");
    await back();
    expect(titleText(app.element)).toBe("První článek");
  });
});

describe("the browser tab names the view (SHELL-3)", () => {
  it("names the page in plain text, its rename, the space, a part of Knihovna and the profile's section; Domů is the wiki", async () => {
    pages[0]!.title = "Plán **vydání**";
    const app = await start("/#/pages/page-1", (path, init) => path.startsWith("/api/pages/page-1") && init?.method === "PUT" ? response({ ...pages[0], title: JSON.parse(String(init.body)).title, version: 2 }) : undefined);
    expect(document.title).toBe("Plán vydání – Atlas");
    await typeTitle("Plán oprav", app.element); leaveTitle(app.element); await settle();
    expect(document.title).toBe("Plán oprav – Atlas");
    await go("#/spaces/space-1");
    expect(document.title).toBe("Engineering – Atlas");
    await go("#/library/drafts");
    expect(document.title).toBe("Moje koncepty – Atlas");
    await go("#/profile/security");
    await vi.waitFor(() => expect(document.title).toBe("Zabezpečení – Profil – Atlas"));
    await go("#/");
    expect(document.title).toBe("Atlas");
  });
});

describe("an address the shell does not open", () => {
  it("clears the space of the page before when the next one is unavailable, so Nový is not offered there (SHELL-17)", async () => {
    const app = await start("/#/pages/page-1");
    expect(app.find(".sidebar-new-page").exists()).toBe(true);
    await go("#/pages/gone");
    expect(app.get("[data-page-unavailable]").text()).toContain("Stránka není dostupná");
    expect(app.find(".sidebar-new-page").exists()).toBe(false);
    expect(app.find(".breadcrumb-label").exists()).toBe(false);
  });

  it("puts a reader who may not create at the space's own address and says why (SHELL-18)", async () => {
    role = "Reader";
    const error = vi.spyOn(toast, "error");
    await start("/#/spaces/space-1/new-page");
    expect(location.hash).toBe("#/spaces/space-1");
    expect(error).toHaveBeenCalledWith("Tohle v tomto prostoru založit nemůžete.", expect.anything());
  });

  it("puts an unknown address at Domů and says so; the empty one says nothing (SHELL-18)", async () => {
    const error = vi.spyOn(toast, "error");
    const app = await start("/#/nonsense");
    expect(location.hash).toBe("#/");
    expect(app.find("[data-home-dashboard]").exists()).toBe(true);
    expect(error).toHaveBeenCalledWith("Tahle adresa ve wiki není, otevřeli jsme Domů.", expect.anything());
    error.mockClear();
    await go("#/library/recent"); await go("#/");
    expect(error).not.toHaveBeenCalled();
  });

  it("keeps the page when the reader skips to the content", async () => {
    const app = await start("/#/pages/page-1");
    (app.get(".skip-link").element as HTMLElement).click(); await settle();
    expect(location.hash).toBe("#/pages/page-1");
    expect(document.activeElement?.id).toBe("main");
  });
});

it("keeps the keyboard on the star while the favourite is being saved, and takes one press at a time (SHELL-15)", async () => {
  let save!: () => void, saves = 0;
  const state = (isFavorite: boolean) => response({ pageId: "page-1", isFavorite, isRead: true });
  const app = await start("/#/pages/page-1", (path, init) => {
    if (!path.includes("favorite") && !path.includes("personal")) return undefined;
    if (!init?.method || init.method === "GET") return state(false);
    saves++;
    return new Promise(resolve => { save = () => resolve(state(true)); });
  });
  const star = app.get<HTMLButtonElement>(".favorite-button").element;
  star.focus();
  star.click(); await settle();
  expect(saves).toBe(1);
  expect(star.disabled).toBe(false);
  expect(star.getAttribute("aria-disabled")).toBe("true");
  expect(document.activeElement).toBe(star);
  star.click(); await settle();
  expect(saves).toBe(1);
  save(); await settle();
  expect(star.hasAttribute("aria-disabled")).toBe(false);
});
