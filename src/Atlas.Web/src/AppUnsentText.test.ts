import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { defineComponent, h, onMounted } from "vue";
import { flushPromises, type VueWrapper } from "@vue/test-utils";
import { toast } from "vue-sonner";
import { typeTitle, leaveTitle, titleText } from "./testing/documentTitle";
import DocumentEditor from "./components/DocumentEditor.vue";
import "./components/InlineMarkdownField.vue"; // lazy in the title: loaded before the first test types into it
import type { Page } from "./api";
import { emptyDocument } from "./document";
import { deliverUnsent, forgetUnsentText, holdUnsentText, setUnsentAccount, unsentTextLeft, unsentTexts } from "./editor/unsentText";
import { jsonResponse as response, mountApp, quietRoutes, resetBrowser, routedFetch, sessionRoutes, type Route } from "./testing/appHarness";

// Text typed into a page on its way to the server (COLL-1 to 5, 8 to 12): the shell's part. The editor's own part is in
// components/DocumentEditor.unsent.test.ts; here its stand-in reports a state and answers its question.
const stub = vi.hoisted(() => ({ mounts: 0, resolveUnsent: vi.fn(async () => true) }));
vi.mock("./components/DocumentEditor.vue", () => ({ __esModule: true, default: defineComponent({
  props: ["value", "readonly"], emits: ["ready", "change", "collaborationStatus"],
  setup(_, { emit, expose }) {
    stub.mounts++;
    expose({ focus: () => true, resolveUnsent: stub.resolveUnsent, capture: () => ({ collaborationGeneration: "generation-1" }) });
    onMounted(() => { emit("ready"); emit("collaborationStatus", synced); });
    return () => h("div");
  },
}) }));
const synced = { enabled: true, canSave: true, connection: "online", pendingChanges: 0, projectionSave: "current", error: null, generation: "generation-1", unsent: false };
const page: Page = { id: "page-1", spaceId: "space-1", parentId: null, title: "Original", version: 2,
  isPublished: true, publishedVersion: 1, contentJson: JSON.stringify(emptyDocument()), activeFrom: "2026-01-01T08:00:00Z", canEdit: true };
const account = (id: string) => ({ id, username: id, displayName: id, isWikiAdmin: false, appearance: { layout: "connected", accent: "blue", mode: "system" } });
const LoginStub = defineComponent({ emits: ["signedIn"], setup: (_, { emit }) => () => ["ann", "bob"].map(id => h("button", { [`data-login-${id}`]: "", onClick: () => emit("signedIn", account(id)) })) });
let wrapper: VueWrapper | undefined;
/** What the server holds and answers; a test changes it as others would. */
let stored: Page, puts: { title: string; expectedVersion: number; collaborationGeneration?: string }[];
let answerPut: ((body: (typeof puts)[number]) => Response | Promise<Response> | undefined) | undefined;
let signedIn: boolean;
async function start(custom?: Route) {
  const team: Route = (path, init) => {
    if (path === "/api/auth/me") return signedIn ? response(account("ann")) : response({ detail: "Přihlaste se." }, 401);
    if (path === "/api/auth/logout") { signedIn = false; return response({}); }
    if (path === "/api/spaces") return response(["space-1", "space-2"].map(id => ({ id, name: id, role: "Writer", icon: "book", color: "blue" })));
    if (path === "/api/pages/page-1" && init?.method === "PUT") {
      const body = JSON.parse(init.body as string);
      puts.push(body);
      const answer = answerPut?.(body);
      if (answer) return answer;
      stored = { ...stored, title: body.title, version: stored.version + 1 };
      return response(stored);
    }
    if (path === "/api/pages/page-1") return response(stored);
    const tree = /^\/api\/spaces\/(space-\d)\/tree$/.exec(path)?.[1];
    if (tree) return response({ spaceId: tree, version: stored.version, items: tree === stored.spaceId ? [{ ...stored, sortOrder: 1024 }] : [] });
    if (/^\/api\/spaces\/space-\d\/pages$/.test(path)) return response([]);
  };
  wrapper = mountApp({ url: "/#/pages/page-1", fetch: routedFetch(custom, team, sessionRoutes, quietRoutes), stubs: { LoginMethods: LoginStub } });
  await flushPromises(); await flushPromises(); await flushPromises();
  return wrapper;
}
const status = (app: VueWrapper, patch: Partial<Record<keyof typeof synced, unknown>>) => {
  app.getComponent(DocumentEditor).vm.$emit("collaborationStatus", { ...synced, ...patch }); return flushPromises();
};
const leave = async (app: VueWrapper) => { await app.get(".sidebar-space-link").trigger("click"); await flushPromises(); await flushPromises(); };
const saveState = (app: VueWrapper) => app.get("[data-page-save-state]");
const typed = (markdown = "Typed text") => ({ account: "ann", pageId: "page-1", title: "Original", markdown: () => markdown });
const notice = (app: VueWrapper) => app.find("[data-unsent-text]");
const dialogButton = (name: string) => [...document.querySelectorAll<HTMLButtonElement>("dialog[open] button")].find(button => button.textContent?.trim() === name);
const closesQuietly = () => { const event = new Event("beforeunload", { cancelable: true }); window.dispatchEvent(event); return !event.defaultPrevented; };
/** A session that goes on without its editor, until the test settles it. */
function session() {
  let settle!: (acknowledged: boolean) => void;
  const settled = new Promise<boolean>(resolve => { settle = resolve; });
  return { pendingChanges: 1, settled, settle, stop: vi.fn(() => settle(false)) };
}
beforeEach(() => { stored = { ...page }; puts = []; answerPut = undefined; signedIn = true; stub.mounts = 0; stub.resolveUnsent.mockReset().mockResolvedValue(true); });
afterEach(() => { wrapper?.unmount(); wrapper = undefined; forgetUnsentText(); setUnsentAccount(undefined); Reflect.deleteProperty(navigator, "clipboard"); resetBrowser(); });

it("asks through the editor before leaving a page whose typing waits behind a lost connection, and stays when the reader stays", async () => {
  const app = await start();
  await status(app, { canSave: false, connection: "reconnecting", pendingChanges: 1, unsent: true });
  stub.resolveUnsent.mockResolvedValueOnce(false);
  await leave(app);
  expect(stub.resolveUnsent).toHaveBeenCalledOnce();
  expect(app.findComponent(DocumentEditor).exists()).toBe(true);
  // Answered (copied or dropped): the editor reports nothing unsent any more and the navigation goes on.
  stub.resolveUnsent.mockImplementationOnce(async () => { await status(app, { canSave: false, connection: "reconnecting", pendingChanges: 1 }); return true; });
  await leave(app);
  expect(app.findComponent(DocumentEditor).exists()).toBe(false);
});

it("asks before leaving while a component's table holds a value it could not write, and drops it only when told to", async () => {
  const app = await start();
  const cell = document.body.appendChild(document.createElement("div"));
  try {
    cell.dataset.mdDraft = "";
    expect(closesQuietly()).toBe(false);
    await leave(app);
    dialogButton("Zůstat")!.click(); await flushPromises();
    expect(app.findComponent(DocumentEditor).exists()).toBe(true);
    await leave(app);
    dialogButton("Zahodit")!.click(); await flushPromises(); await flushPromises();
    expect(app.findComponent(DocumentEditor).exists()).toBe(false);
  } finally { cell.remove(); }
});

it("offers held text wherever the reader is until it is copied, and the tab asks before closing meanwhile", async () => {
  const app = await start();
  await leave(app);
  expect(closesQuietly()).toBe(true);
  const left = session();
  deliverUnsent(left, typed());
  expect(closesQuietly()).toBe(false);
  expect(notice(app).exists()).toBe(false);
  left.settle(false); await flushPromises();
  expect(notice(app).text()).toContain("Original");
  const writeText = vi.fn(() => Promise.reject(new Error("denied")));
  Object.defineProperty(navigator, "clipboard", { configurable: true, value: { writeText } });
  await notice(app).get("[data-unsent-copy]").trigger("click"); await flushPromises();
  expect(closesQuietly()).toBe(false);
  writeText.mockImplementation(() => Promise.resolve() as never);
  await notice(app).get("[data-unsent-copy]").trigger("click"); await flushPromises();
  expect(writeText).toHaveBeenLastCalledWith("Typed text");
  expect(closesQuietly()).toBe(true);
  await notice(app).get("[data-unsent-close]").trigger("click"); await flushPromises();
  expect(unsentTexts.value).toEqual([]);
});

it.each([["ann", true], ["bob", false]] as const)("after the session ended, %s signing in finds the unsent text: %s", async (who, offered) => {
  const app = await start();
  signedIn = false;
  deliverUnsent(session(), typed());
  const { checkSessionAfterLiveFailure } = await import("./api");
  await checkSessionAfterLiveFailure(undefined); await flushPromises(); await flushPromises();
  // The sign-in says that something waits, never what or where.
  await vi.waitFor(() => expect(app.find("[data-unsent-waiting]").exists()).toBe(true));
  expect(app.get("#main").text()).not.toContain("Original");
  expect(closesQuietly()).toBe(false);
  signedIn = true;
  await app.get(`[data-login-${who}]`).trigger("click"); await flushPromises(); await flushPromises();
  expect(notice(app).exists()).toBe(offered);
  expect(unsentTextLeft()).toBe(offered);
});

it("offers a title typed and not saved when the session ended", async () => {
  const app = await start();
  await typeTitle("Typed title", app.element);
  signedIn = false;
  const { checkSessionAfterLiveFailure } = await import("./api");
  await checkSessionAfterLiveFailure(undefined);
  await vi.waitFor(() => expect(app.find("[data-unsent-waiting]").exists()).toBe(true));
  signedIn = true;
  await app.get("[data-login-ann]").trigger("click"); await flushPromises(); await flushPromises();
  expect(unsentTexts.value.map(text => text.markdown())).toEqual(["Typed title"]);
});

it("signs out once a page that was left has delivered its typing, and asks when it cannot", async () => {
  vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
  const app = await start();
  const fetched = () => vi.mocked(fetch).mock.calls.filter(([path]) => path === "/api/auth/logout").length;
  const logout = async () => { (app.vm as unknown as { $: { setupState: { logout(): Promise<void> } } }).$.setupState.logout(); await flushPromises(); };
  const left = session();
  deliverUnsent(left, typed());
  await logout();
  expect(fetched()).toBe(0);
  await vi.advanceTimersByTimeAsync(5000); await flushPromises();
  expect(fetched()).toBe(0);
  dialogButton("Zůstat")!.click(); await flushPromises(); await vi.advanceTimersByTimeAsync(500);
  expect(app.findComponent(DocumentEditor).exists()).toBe(true);
  await logout();
  left.settle(true); await flushPromises(); await flushPromises();
  expect(fetched()).toBe(1);
  expect(unsentTextLeft()).toBe(false);
});

it("saves a title typed and not confirmed when the reader leaves (COLL-8)", async () => {
  const app = await start();
  await typeTitle("Typed title", app.element);
  await leave(app);
  expect(puts).toEqual([expect.objectContaining({ title: "Typed title", collaborationGeneration: "generation-1" })]);
});

it("saves the title of a page left while its last keystrokes are on their way, over the version the server stored meanwhile", async () => {
  vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
  const app = await start();
  await typeTitle("Typed title", app.element);
  await status(app, { canSave: false, pendingChanges: 1 });
  // The server is still projecting the last keystrokes, then stores the page itself as its last writer leaves.
  answerPut = body => {
    if (puts.length <= 38) return response({ code: "collaboration_pending", detail: "Společné změny se ještě ukládají." }, 409);
    if (puts.length === 39) stored = { ...stored, version: 3 };
    if (body.expectedVersion !== stored.version) return response({ code: "version_conflict", detail: "Stránku mezitím změnil jiný uživatel." }, 409);
  };
  const failed = vi.spyOn(toast, "error");
  await leave(app);
  await vi.advanceTimersByTimeAsync(20_000); await flushPromises();
  expect(stored).toMatchObject({ title: "Typed title", version: 4 });
  expect(failed).not.toHaveBeenCalled();
});

it("goes home after the editor went with text it reported unsent: nobody is left to ask about it", async () => {
  const app = await start();
  const gone = app.getComponent(DocumentEditor);
  await leave(app);
  expect(app.findComponent(DocumentEditor).exists()).toBe(false);
  // Its session's last word comes after it: the leave question used to ask it for ever, and the tab froze.
  gone.vm.$emit("collaborationStatus", { ...synced, unsent: true }); await flushPromises();
  (app.vm as unknown as { $: { setupState: { home(): void } } }).$.setupState.home(); await flushPromises();
  expect(location.hash).toBe("#/");
});

it("does not put the title of a left page over a newer one given meanwhile, also when the page is open again", async () => {
  vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
  const app = await start();
  await typeTitle("Typed title", app.element);
  answerPut = body => body.title === "Typed title" && stored.version === 2 ? response({ detail: "Neočekávaná chyba serveru." }, 500)
    : body.expectedVersion !== stored.version ? response({ code: "version_conflict", detail: "Stránku mezitím změnil jiný uživatel." }, 409) : undefined;
  await leave(app);
  expect(puts).toHaveLength(1);
  stored = { ...stored, title: "Newer title", version: 3 };
  location.hash = "#/pages/page-1"; window.dispatchEvent(new HashChangeEvent("hashchange")); window.dispatchEvent(new PopStateEvent("popstate"));
  await flushPromises(); await vi.advanceTimersByTimeAsync(500); await flushPromises();
  expect(app.findComponent(DocumentEditor).exists()).toBe(true);
  await vi.advanceTimersByTimeAsync(3000); await flushPromises();
  expect(puts.length).toBeGreaterThan(1);
  expect(stored.title).toBe("Newer title");
  expect(unsentTexts.value.map(text => text.markdown())).toEqual(["Typed title"]);
});

it("asks before signing out while the title of a page left before still waits for the server", async () => {
  vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
  const app = await start();
  await typeTitle("Typed title", app.element);
  answerPut = () => response({ detail: "Neočekávaná chyba serveru." }, 500);
  await leave(app);
  void (app.vm as unknown as { $: { setupState: { logout(): Promise<void> } } }).$.setupState.logout(); await flushPromises();
  await vi.advanceTimersByTimeAsync(5000); await flushPromises();
  expect(vi.mocked(fetch).mock.calls.filter(([path]) => path === "/api/auth/logout")).toHaveLength(0);
  expect(dialogButton("Zůstat")).toBeDefined();
});

it("runs operations that waited one after another", async () => {
  const app = await start();
  const { run } = (app.vm as unknown as { $: { setupState: { run(action: () => Promise<void>): Promise<boolean> } } }).$.setupState;
  let running = 0, most = 0;
  const all = [1, 2, 3].map(() => run(async () => { most = Math.max(most, ++running); await flushPromises(); running--; }));
  expect(await Promise.all(all)).toEqual([true, true, true]);
  expect(most).toBe(1);
});

it.each([
  ["a lost request", () => Promise.reject(new TypeError("Failed to fetch"))],
  ["a server error", () => response({ detail: "Neočekávaná chyba serveru." }, 500)],
])("tries a checkpoint again by itself after %s (COLL-9)", async (_, fail) => {
  vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
  const app = await start();
  answerPut = fail;
  app.getComponent(DocumentEditor).vm.$emit("change"); await flushPromises();
  await vi.advanceTimersByTimeAsync(1600); await flushPromises();
  expect(puts).toHaveLength(1);
  expect(saveState(app).attributes("data-save-state")).toBe("error");
  answerPut = undefined;
  await vi.advanceTimersByTimeAsync(1100); await flushPromises();
  expect(puts).toHaveLength(2);
  expect(saveState(app).attributes("data-save-state")).toBe("saved");
});

it("says why saving fails on a press of the state, and tries again from there (COLL-10, COLL-11)", async () => {
  vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
  const app = await start();
  answerPut = () => response({ detail: "Stránka je příliš velká." }, 400);
  app.getComponent(DocumentEditor).vm.$emit("change"); await flushPromises();
  await vi.advanceTimersByTimeAsync(1600); await flushPromises();
  await saveState(app).get("button").trigger("click"); await flushPromises();
  expect(document.querySelector("[data-save-state-detail]")!.textContent).toContain("Stránka je příliš velká.");
  answerPut = undefined;
  document.querySelector<HTMLButtonElement>("[data-save-state-retry]")!.click(); await flushPromises();
  expect(puts).toHaveLength(2);
  expect(saveState(app).attributes("data-save-state")).toBe("saved");
  // The session failed: nothing more is saved, whatever the last checkpoint said.
  app.getComponent(DocumentEditor).vm.$emit("change");
  await status(app, { canSave: false, connection: "failed", error: { message: "[DOCUMENT_FULL] full" } });
  expect(saveState(app).attributes("data-save-state")).toBe("error");
});

it("gives editing back once the right to write returned and the tab is looked at (COLL-12)", async () => {
  const app = await start();
  stored = { ...stored, canEdit: false };
  await status(app, { canSave: false, connection: "failed", error: { message: "[READ_ONLY] Stránku už nesmíte upravovat." } });
  await vi.waitFor(() => expect(app.find("[data-page-write-revoked]").exists()).toBe(true));
  expect(app.getComponent(DocumentEditor).props("readonly")).toBe(true);
  stored = { ...stored, canEdit: true };
  window.dispatchEvent(new Event("focus"));
  await vi.waitFor(() => expect(app.find("[data-page-write-revoked]").exists()).toBe(false));
  await vi.waitFor(() => expect(app.getComponent(DocumentEditor).props("readonly")).toBe(false));
});

it("keeps the editor of a page moved to another space, whose session goes on in the new one (COLL-5)", async () => {
  const app = await start();
  await typeTitle("Typed title", app.element);
  stored = { ...stored, spaceId: "space-2", version: 3 };
  await status(app, { canSave: false, connection: "failed", error: { message: "[FORBIDDEN] Access to the document has been revoked." } });
  await vi.waitFor(() => expect(app.getComponent(DocumentEditor).attributes("space-id") ?? app.getComponent(DocumentEditor).vm.$attrs.spaceId).toBe("space-2"));
  expect(stub.mounts).toBe(1);
  // The title being typed is still there too.
  expect(titleText(app.element)).toBe("Typed title");
  await status(app, {});
  leaveTitle(app.element); await flushPromises(); await flushPromises();
  expect(puts.at(-1)).toMatchObject({ title: "Typed title", expectedVersion: 3 });
});

it("keeps held text through a page that opens again after the trash", async () => {
  const app = await start();
  holdUnsentText(typed());
  await flushPromises();
  expect(notice(app).exists()).toBe(true);
  await leave(app);
  expect(notice(app).exists()).toBe(true);
});
