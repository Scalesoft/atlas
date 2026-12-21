import { afterEach, describe, expect, it, vi } from "vitest";
import { flushPromises, mount, type VueWrapper } from "@vue/test-utils";
import PageOrganizationPanel from "./PageOrganizationPanel.vue";
import { ApiError, type Page } from "../api";
import { organizationApi, type OrganizationTree, type TrashList } from "../organization";
import { objectApi } from "../objects/objectApi";

// InlineMarkdown's reader is a lazy chunk: loaded here, so the wait for a drawn title is not for a cold transform under a busy run.
await Promise.all([import("../boards/editorBlocks"), import("./boards/text/boardMarkdownText")]);

vi.mock("../organization", () => ({ organizationApi: {
  tree: vi.fn(), trashList: vi.fn(), move: vi.fn(), moveSpace: vi.fn(), trash: vi.fn(), untrash: vi.fn(),
} }));
vi.mock("../objects/objectApi", () => ({ objectApi: { purge: vi.fn() } }));
let wrapper: VueWrapper | undefined;
const page: Page = {
  id: "page", spaceId: "space", parentId: null, title: "Příručka", version: 3,
  isPublished: true, publishedVersion: 2, contentJson: "live-rich", activeFrom: "2026-01-01T08:00:00Z", canEdit: true,
};
function tree(version = 7, pageVersion = 3): OrganizationTree {
  return { spaceId: "space", version, items: [
    { id: "page", parentId: null, title: "Příručka", version: pageVersion, sortOrder: 1024, isPublished: true, canEdit: true },
    { id: "child", parentId: "page", title: "Podstránka", version: 1, sortOrder: 1024, isPublished: false, canEdit: true },
    { id: "target", parentId: null, title: "Cíl", version: 1, sortOrder: 2048, isPublished: true, canEdit: true },
  ] };
}
function trashList(): TrashList {
  return { spaceId: "space", version: 7, hasMore: false, items: [
    { id: "trashed", parentId: "missing", title: "Smazaná", version: 2, trashedAt: "2026-09-06T12:00:00Z", trashedById: "admin", trashedByName: "Správce", trashBatchId: "batch" },
  ] };
}
async function open(overrides: Record<string, unknown> = {}, ownTree = false) {
  if (!ownTree) vi.mocked(organizationApi.tree).mockResolvedValue(tree());
  vi.mocked(organizationApi.trashList).mockResolvedValue(trashList());
  wrapper = mount(PageOrganizationPanel, {
    props: { spaceId: "space", spaceRole: "Writer", isWikiAdmin: false, page, ...overrides }, attachTo: document.body,
  });
  await flushPromises();
  return wrapper;
}
afterEach(() => {
  wrapper?.unmount(); wrapper = undefined; vi.resetAllMocks(); document.body.innerHTML = "";
});

describe("page organization", () => {
  it('finds a sibling position without a flat select and sends the chosen before-page ID', async () => {
    vi.mocked(organizationApi.tree).mockResolvedValue({ ...tree(), items: [...tree().items, { id: 'last', parentId: null, title: 'Poslední', version: 1, sortOrder: 3072, isPublished: true, canEdit: true }] });
    await open({}, true);
    expect(wrapper!.find('select#organization-before').exists()).toBe(false);
    await wrapper!.get('[aria-controls=organization-position-reveal]').trigger('click'); await flushPromises();
    await wrapper!.get('#organization-before input').setValue('Posledni');
    await wrapper!.get('#organization-before [data-page-id="last"]').trigger('click');
    vi.mocked(organizationApi.move).mockResolvedValue({ version: 8, affectedIds: ['page'], hasSiblingTitleCollision: false });
    await wrapper!.get('form[aria-label="Přesunout stránku"]').trigger('submit'); await flushPromises();
    expect(organizationApi.move).toHaveBeenCalledWith('page', null, 'last', 7);
  });
  // SHELL-12: opened and confirmed, the page jumped to the end of its level and „Stránka byla přesunuta“ said so.
  it("opens at the page's own place, moves nothing until another one is chosen, and closes once it moved", async () => {
    await open();
    expect(wrapper!.get(".app-dialog-header h2").text()).toBe("Přesunout stránku");
    const form = wrapper!.get('form[aria-label="Přesunout stránku"]'), submit = () => form.get<HTMLButtonElement>("button[type=submit]").element;
    expect(wrapper!.get("[aria-controls=organization-position-reveal]").text()).toContain("Cíl");
    expect(submit().disabled).toBe(true);
    await form.trigger("submit"); await flushPromises();
    expect(organizationApi.move).not.toHaveBeenCalled();
    // Under another page and back again: its own place, not the end of the level.
    await wrapper!.get('#organization-parent [data-page-id="target"]').trigger("click");
    expect(submit().disabled).toBe(false);
    await wrapper!.get('#organization-parent [data-page-id=""]').trigger("click");
    expect(submit().disabled).toBe(true);
    await wrapper!.get('#organization-parent [data-page-id="target"]').trigger("click");
    vi.mocked(organizationApi.move).mockResolvedValue({ version: 8, affectedIds: ["page"], hasSiblingTitleCollision: false });
    await form.trigger("submit"); await flushPromises();
    expect(organizationApi.move).toHaveBeenCalledWith("page", "target", null, 7);
    expect(wrapper!.emitted("close")).toHaveLength(1);
  });
  it("U14: places a board: only its location (no rename, trash or move to another space), sent to the board's own move", async () => {
    vi.mocked(organizationApi.tree).mockResolvedValue({ ...tree(), items: [...tree().items, { id: "board-1", parentId: "page", title: "Plán", version: 1, sortOrder: 4096, isPublished: true, canEdit: true, type: "board" }] });
    vi.mocked(organizationApi.trashList).mockResolvedValue(trashList());
    wrapper = mount(PageOrganizationPanel, { props: { spaceId: "space", spaceRole: "Writer", isWikiAdmin: false, board: { id: "board-1", title: "Plán" },
      spaces: [{ id: "space", name: "Source", role: "Writer" }, { id: "destination", name: "Target", role: "Writer" }] as never }, attachTo: document.body });
    await flushPromises();
    expect(wrapper.find(".organization-trash-trigger").exists()).toBe(false);
    expect(wrapper.find(".organization-transfer").exists()).toBe(false);
    expect(wrapper.get('#organization-parent [data-page-id="page"]').attributes("aria-selected")).toBe("true");
    expect(document.activeElement).toBe(wrapper.get('#organization-parent .location-search input').element);
    await wrapper.get('#organization-parent [data-page-id="target"]').trigger("click");
    vi.mocked(organizationApi.move).mockResolvedValue({ version: 8, affectedIds: ["board-1"], hasSiblingTitleCollision: false });
    await wrapper.get('form[aria-label="Přesunout tabuli"]').trigger("submit"); await flushPromises();
    expect(organizationApi.move).toHaveBeenCalledWith("board-1", "target", null, 7, "board");
    expect(wrapper.emitted("changed")?.[0]?.[0]).toEqual({ kind: "move", affectedIds: ["board-1"] });
  });
  it("asks before trashing a leaf page in the one shared confirmation, and Zrušit goes back to the organization", async () => {
    await open({ page: { ...page, id: 'target', title: 'Cíl' } });
    await wrapper!.get('button[aria-label="Přesunout do koše"]').trigger('click'); await flushPromises();
    expect(organizationApi.trash).not.toHaveBeenCalled();
    expect(wrapper!.getComponent({ name: "ConfirmDialog" }).props("title")).toBe("Přesunout stránku do koše?");
    expect(wrapper!.find(".organization-trash-confirm").exists()).toBe(false);
    document.querySelector<HTMLButtonElement>("[data-confirm-cancel]")!.click(); await flushPromises();
    expect(wrapper!.find(".organization-dialog").exists()).toBe(true);
    expect(wrapper!.emitted("close")).toBeUndefined();
    await wrapper!.get('button[aria-label="Přesunout do koše"]').trigger('click'); await flushPromises();
    vi.mocked(organizationApi.trash).mockResolvedValue({ version: 8, affectedIds: ['target'], hasSiblingTitleCollision: false });
    document.querySelector<HTMLButtonElement>("[data-confirm-action]")!.click(); await flushPromises();
    expect(organizationApi.trash).toHaveBeenCalledWith('target', false, 7, 1);
  });
  // T7: the page menu's „Přesunout do koše“ is the same ConfirmDialog as a board's, with the subpages' choice inside it.
  it("asks for the trash from the page menu in the shared confirmation, the subpages included only once chosen", async () => {
    await open({ startWithTrash: true });
    const dialog = wrapper!.getComponent({ name: "ConfirmDialog" });
    expect(dialog.props("title")).toBe("Přesunout stránku do koše?");
    const confirm = () => document.querySelector<HTMLButtonElement>("[data-confirm-action]")!;
    expect(confirm().disabled).toBe(true);
    const include = document.querySelector<HTMLInputElement>(".organization-check input[type=checkbox]")!;
    include.click(); await flushPromises();
    expect(confirm().disabled).toBe(false);
    vi.mocked(organizationApi.trash).mockResolvedValue({ version: 8, affectedIds: ['page', 'child'], hasSiblingTitleCollision: false });
    confirm().click(); await flushPromises();
    expect(organizationApi.trash).toHaveBeenCalledWith('page', true, 7, 3);
    expect(wrapper!.emitted('changed')).toEqual([[{ kind: 'trash', affectedIds: ['page', 'child'] }]]);
  });
  it("does not promise the space's administrator for a page that was never published (CONCEPT-1)", async () => {
    await open({ startWithTrash: true });
    expect(document.querySelector("dialog")!.textContent).toContain("Správce ji může obnovit");
    wrapper!.unmount(); await open({ startWithTrash: true, page: { ...page, isPublished: false } });
    expect(document.querySelector("dialog")!.textContent).toContain("Správce wiki ji může obnovit");
  });
  // The move to another space is a collapsed option: open it, then pick the space from the searchable list.
  async function pickTargetSpace(onlyOptions = false) {
    await wrapper!.get("[aria-controls=organization-transfer-reveal]").trigger("click"); await flushPromises();
    expect(wrapper!.findAll("#organization-target-space [data-value]").map(x => x.attributes("data-value"))).toEqual(["destination"]);
    if (!onlyOptions) await wrapper!.get("#organization-target-space [data-value=destination]").trigger("click");
  }
  it("requires destination access acknowledgement and subtree confirmation before a cross-space move", async () => {
    await open({ spaces: [{ id: "space", name: "Source", role: "Writer" }, { id: "destination", name: "Target", role: "Writer" }, { id: "reader", name: "Read only", role: "Reader" }] });
    await pickTargetSpace(true);
    vi.mocked(organizationApi.tree).mockResolvedValue({ spaceId: "destination", version: 11, items: [] });
    await wrapper!.get("#organization-target-space [data-value=destination]").trigger("click"); await flushPromises();
    const form = wrapper!.findAll("form").find(form => form.text().includes("Přesun do jiného prostoru"))!;
    await form.trigger("submit"); expect(organizationApi.moveSpace).not.toHaveBeenCalled();
    await wrapper!.get("#organization-ack-access").setValue(true);
    await form.trigger("submit"); expect(organizationApi.moveSpace).not.toHaveBeenCalled();
    await form.findAll("input[type=checkbox]")[0]!.setValue(true);
    vi.mocked(organizationApi.moveSpace).mockResolvedValue({ sourceSpaceId: "space", targetSpaceId: "destination", sourceVersion: 9, targetVersion: 13, affectedIds: ["page", "child"] });
    await form.trigger("submit"); await flushPromises();
    expect(organizationApi.moveSpace).toHaveBeenCalledWith("page", { targetSpaceId: "destination", parentId: null, beforePageId: null, includeSubtree: true, expectedSourceTreeVersion: 7, expectedTargetTreeVersion: 11, expectedVersion: 3, acknowledgeAccessChange: true });
    expect(wrapper!.emitted("changed")?.[0]?.[0]).toEqual({ kind: "move-space", sourceSpaceId: "space", targetSpaceId: "destination", affectedIds: ["page", "child"] });
    expect(wrapper!.emitted("close")).toHaveLength(1);
  });
  it("keeps the target and acknowledgement on cross-space CAS conflicts and reloads both tree versions", async () => {
    await open({ spaces: [{ id: "destination", name: "Target", role: "Writer" }] });
    vi.mocked(organizationApi.tree).mockResolvedValue({ spaceId: "destination", version: 11, items: [] });
    await pickTargetSpace(); await flushPromises();
    const form = wrapper!.findAll("form").find(form => form.text().includes("Přesun do jiného prostoru"))!;
    await form.findAll("input[type=checkbox]")[0]!.setValue(true); await wrapper!.get("#organization-ack-access").setValue(true);
    vi.mocked(organizationApi.moveSpace).mockRejectedValue(new ApiError(409, "Conflict", "tree_conflict"));
    await form.trigger("submit"); await flushPromises();
    expect(wrapper!.get("#organization-target-space [data-value=destination]").attributes("data-state")).toBe("checked");
    expect(wrapper!.get("#organization-ack-access").element).toHaveProperty("checked", true);
    vi.mocked(organizationApi.tree).mockImplementation(async id => id === "space" ? tree(12) : { spaceId: "destination", version: 15, items: [] });
    await wrapper!.get(".organization-refresh").trigger("click"); await flushPromises();
    expect(organizationApi.tree).toHaveBeenLastCalledWith("destination");
    expect(wrapper!.emitted("changed")).toBeUndefined();
  });
  it("excludes the page and descendants as move destinations and never submits without the host guard", async () => {
    const guard = vi.fn().mockResolvedValue(false);
    await open({ beforeMutation: guard });
    expect(wrapper!.get("#organization-parent").findAll('[role=treeitem]').map(item => item.attributes('data-page-id'))).toEqual(["", "target"]);
    await wrapper!.get('#organization-parent [data-page-id="target"]').trigger('click');
    await wrapper!.findAll("form")[0]!.trigger("submit"); await flushPromises();
    expect(guard).toHaveBeenCalledOnce(); expect(organizationApi.move).not.toHaveBeenCalled();
    guard.mockResolvedValue(true);
    vi.mocked(organizationApi.move).mockResolvedValue({ version: 8, affectedIds: ["page"], hasSiblingTitleCollision: false });
    await wrapper!.findAll("form")[0]!.trigger("submit"); await flushPromises();
    expect(organizationApi.move).toHaveBeenCalledWith("page", "target", null, 7);
    expect(wrapper!.emitted("changed")).toEqual([[{ kind: "move", affectedIds: ["page"] }]]);
  });

  it("requires explicit subtree confirmation for trash and carries the current content CAS", async () => {
    await open();
    await wrapper!.get('button[aria-label="Přesunout do koše"]').trigger('click'); await flushPromises();
    const confirm = () => document.querySelector<HTMLButtonElement>("[data-confirm-action]")!;
    expect(confirm().disabled).toBe(true);
    document.querySelector<HTMLInputElement>(".organization-check input[type=checkbox]")!.click(); await flushPromises();
    vi.mocked(organizationApi.trash).mockResolvedValue({ version: 9, affectedIds: ["page", "child"], hasSiblingTitleCollision: false });
    confirm().click(); await flushPromises();
    expect(organizationApi.trash).toHaveBeenCalledWith("page", true, 7, 3);
    expect(wrapper!.emitted("changed")).toEqual([[{ kind: "trash", affectedIds: ["page", "child"] }]]);
    expect(wrapper!.emitted("close")).toHaveLength(1);
  });

  it("does not request administration data for Readers or expose trash restoration to Writers", async () => {
    await open({ spaceRole: "Reader", page: { ...page, canEdit: false } });
    expect(organizationApi.tree).not.toHaveBeenCalled(); expect(wrapper!.find("form").exists()).toBe(false);
    await wrapper!.setProps({ page: undefined, spaceRole: "Writer" }); await flushPromises();
    expect(organizationApi.trashList).not.toHaveBeenCalled(); expect(wrapper!.find("form").exists()).toBe(false);
  });

  it("restores to an explicit active destination and shows a duplicate-title notice without replacing content", async () => {
    await open({ page: undefined, spaceRole: "Admin" });
    await wrapper!.get(".organization-trash-list button").trigger("click");
    expect(wrapper!.get('#organization-restore-parent [data-page-id=""]').attributes('aria-selected')).toBe('true');
    await wrapper!.get('#organization-restore-parent [data-page-id="target"]').trigger('click');
    vi.mocked(organizationApi.untrash).mockResolvedValue({ version: 8, affectedIds: ["trashed"], hasSiblingTitleCollision: true });
    await wrapper!.get("form").trigger("submit"); await flushPromises();
    expect(organizationApi.untrash).toHaveBeenCalledWith("trashed", "target", false, 7, undefined);
    expect(wrapper!.text()).toContain("obě zůstaly zachované");
    expect(wrapper!.emitted("changed")).toEqual([[{ kind: "untrash", affectedIds: ["trashed"] }]]);
  });

  it("shows a Markdown title as its marks in the trash and its plain text in the labels", async () => {
    vi.mocked(organizationApi.tree).mockResolvedValue(tree());
    vi.mocked(organizationApi.trashList).mockResolvedValue({ ...trashList(), items: [{ ...trashList().items[0]!, title: "Plán **vydání**" }] });
    wrapper = mount(PageOrganizationPanel, { props: { spaceId: "space", spaceRole: "Admin", isWikiAdmin: false }, attachTo: document.body });
    await flushPromises();
    const row = wrapper.get('[data-trash-row="trashed"]');
    expect(row.text()).not.toContain("**");
    // The Markdown reader loads lazily; until then the row reads the plain text.
    await vi.waitFor(() => expect(row.get("strong strong").text()).toBe("vydání"));
    expect(row.get("[data-trash-restore]").attributes("aria-label")).toBe("Obnovit: Plán vydání");
    await row.get("[data-trash-restore]").trigger("click"); await flushPromises();
    expect(wrapper.get(".organization-restore h3").text()).toBe("Obnovit „Plán vydání“");
  });

  it("lists a trashed board with the pages, restores it through its own endpoint and never offers a board as a parent", async () => {
    vi.mocked(organizationApi.tree).mockResolvedValue({ ...tree(), items: [...tree().items, { id: "plan", parentId: "target", title: "Plán", version: 0, sortOrder: 4096, isPublished: true, canEdit: true, type: "board" }] });
    vi.mocked(organizationApi.trashList).mockResolvedValue({ ...trashList(), items: [...trashList().items,
      { id: "old-board", parentId: "target", title: "Stará tabule", version: 0, trashedAt: "2026-10-26T12:00:00Z", trashedById: "admin", trashedByName: null, trashBatchId: "b2", type: "board" }] });
    wrapper = mount(PageOrganizationPanel, { props: { spaceId: "space", spaceRole: "Admin", isWikiAdmin: false }, attachTo: document.body });
    await flushPromises();
    const boardRow = wrapper.get('[data-trash-row="old-board"]');
    expect(boardRow.text()).toContain("Tabule · do koše"); expect(boardRow.get("[data-trash-restore]").attributes("aria-label")).toBe("Obnovit: Stará tabule");
    await boardRow.get("[data-trash-restore]").trigger("click"); await flushPromises();
    // Back where it was, under its page; the board in the tree is no place to restore to, and a board has no subpages.
    expect(wrapper.get('#organization-restore-parent [data-page-id="target"]').attributes("aria-selected")).toBe("true");
    expect(wrapper.find('#organization-restore-parent [data-page-id="plan"]').exists()).toBe(false);
    expect(wrapper.text()).not.toContain("Obnovit i podstránky");
    vi.mocked(organizationApi.untrash).mockResolvedValue({ version: 8, affectedIds: ["old-board"], hasSiblingTitleCollision: false });
    await wrapper.get("form").trigger("submit"); await flushPromises();
    expect(organizationApi.untrash).toHaveBeenCalledWith("old-board", "target", false, 7, "board");
    expect(wrapper.text()).toContain("Tabule byla obnovena na vybrané místo.");
  });

  it("deletes a page and a board permanently on the one object path, after asking, and reads the trash again after a page", async () => {
    vi.mocked(organizationApi.tree).mockResolvedValue(tree());
    vi.mocked(organizationApi.trashList).mockResolvedValue({ ...trashList(), items: [...trashList().items,
      { id: "old-board", parentId: "target", title: "Stará tabule", version: 0, trashedAt: "2026-10-26T12:00:00Z", trashedById: "admin", trashedByName: null, trashBatchId: "b2", type: "board" }] });
    vi.mocked(objectApi.purge).mockResolvedValue();
    wrapper = mount(PageOrganizationPanel, { props: { spaceId: "space", spaceRole: "Admin", isWikiAdmin: false }, attachTo: document.body });
    await flushPromises();
    const confirm = () => document.querySelector("[data-confirm-action]") as HTMLButtonElement;
    await wrapper.get('[data-trash-row="trashed"] [data-trash-purge]').trigger("click"); await flushPromises();
    expect(document.body.textContent).toContain("Podstránky, které šly do koše s ní");
    expect(objectApi.purge).not.toHaveBeenCalled();
    vi.mocked(organizationApi.trashList).mockClear();
    confirm().click(); await flushPromises();
    expect(objectApi.purge).toHaveBeenCalledWith("trashed");
    expect(organizationApi.trashList).toHaveBeenCalled();
    await wrapper.get('[data-trash-row="old-board"] [data-trash-purge]').trigger("click"); await flushPromises();
    confirm().click(); await flushPromises();
    expect(objectApi.purge).toHaveBeenLastCalledWith("old-board");
    expect(organizationApi.untrash).not.toHaveBeenCalled();
  });

  it("drops a late mutation response after permission is lost and Escape restores opener focus", async () => {
    const opener = document.createElement("button"); document.body.append(opener); opener.focus();
    await open();
    expect(wrapper!.get(".app-dialog-header h2").text()).toBe("Přesunout stránku");
    // Focus starts on the panel's first control, not on the close button before it (keyboard pass).
    expect(wrapper!.get('dialog').element.contains(document.activeElement)).toBe(true);
    expect(document.activeElement).not.toBe(wrapper!.get('.app-dialog-header [aria-label="Zavřít"]').element);
    let resolve!: (value: unknown) => void;
    await wrapper!.get('#organization-parent [data-page-id="target"]').trigger("click");
    vi.mocked(organizationApi.move).mockReturnValue(new Promise(done => { resolve = done as never; }));
    await wrapper!.findAll("form")[0]!.trigger("submit"); await flushPromises();
    await wrapper!.setProps({ spaceRole: "Reader", page: { ...page, canEdit: false } });
    resolve({ version: 8, affectedIds: ["page"], hasSiblingTitleCollision: false } as never); await flushPromises();
    expect(wrapper!.emitted("changed")).toBeUndefined();
    await wrapper!.get("dialog").trigger("cancel");
    expect(wrapper!.emitted("close")).toHaveLength(1);
    wrapper!.unmount(); wrapper = undefined;
    expect(document.activeElement).toBe(opener);
  });

  it("titles the trash on its own and never leaks the internal organisation label", async () => {
    vi.mocked(organizationApi.tree).mockResolvedValue({ spaceId: "space", version: 3, items: [] });
    vi.mocked(organizationApi.trashList).mockResolvedValue({ spaceId: "space", version: 7, items: [], hasMore: false });
    wrapper = mount(PageOrganizationPanel, { props: { spaceId: "space", spaceRole: "Admin" as const, isWikiAdmin: false }, attachTo: document.body });
    await flushPromises();
    expect(wrapper.get(".app-dialog-header h2").text()).toBe("Koš stránek");
    expect(wrapper.get(".app-dialog-header button").attributes("aria-label")).toBe("Zavřít koš stránek");
    expect(wrapper.html()).not.toContain("Zavřít organizaci");
  });

  it("shows an empty trash as its empty state alone, without a restore hint or an empty list frame", async () => {
    vi.mocked(organizationApi.tree).mockResolvedValue({ spaceId: "space", version: 3, items: [] });
    vi.mocked(organizationApi.trashList).mockResolvedValue({ spaceId: "space", version: 7, items: [], hasMore: false });
    wrapper = mount(PageOrganizationPanel, { props: { spaceId: "space", spaceRole: "Admin" as const, isWikiAdmin: false }, attachTo: document.body });
    await flushPromises();
    expect(wrapper.text()).toContain("Koš stránek je prázdný");
    expect(wrapper.text()).not.toContain("Obnova zachová");
    expect(wrapper.find(".organization-trash-list ul").exists()).toBe(false);
  });
});
