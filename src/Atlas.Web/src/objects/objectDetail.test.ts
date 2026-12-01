import { afterEach, expect, it } from "vitest";
import { nextTick } from "vue";
import { useWorkspacePanel } from "../composables/useWorkspacePanel";
import { liveObjects } from "./liveObjects";
import { showObjectDetail } from "./objectDetail";

const panel = useWorkspacePanel();
afterEach(() => panel.reset());
const contact = (id: string, directoryId?: string) => liveObjects.seed({ id, typeId: "atlas.contact", version: 1, title: "Eva", data: { name: "Eva", directoryId }, canEdit: false, available: true });
const tabIds = () => panel.tabs.value?.map(tab => tab.id);

it("gives a person their own tabs and the dock's footer, Aktivita only with an account", async () => {
  contact("c-ext");
  showObjectDetail({ id: "c-ext", typeId: "atlas.contact", title: "Ota", spaceId: "" }, { onOpen: () => {} }, true, "history");
  expect(tabIds()).toEqual(["overview", "mentions", "comments"]);
  expect(panel.tabs.value?.map(tab => tab.label)).toEqual(["Přehled", "Výskyty", "Diskuse"]);
  // A tab a person does not have (Historie) opens Přehled.
  expect(panel.activeTab.value).toBe("overview");
  expect(panel.footer.value).not.toBeNull();
  // A tree node opens a contact not read yet: Aktivita comes once it is known to be someone's account.
  showObjectDetail({ id: "c-new", typeId: "atlas.contact", title: "Eva", spaceId: "" }, { onOpen: () => {} });
  expect(tabIds()).toEqual(["overview", "mentions", "comments"]);
  contact("c-new", "acc-1");
  await nextTick();
  expect(tabIds()).toEqual(["overview", "activity", "mentions", "comments"]);
});

it("keeps a page's tabs and gives it no footer", () => {
  showObjectDetail({ id: "p-1", typeId: "atlas.page", title: "Úvod", spaceId: "s" }, { onOpen: () => {} }, true, "usage");
  expect(tabIds()).toEqual(["overview", "relations", "usage", "history", "comments"]);
  expect(panel.activeTab.value).toBe("usage");
  expect(panel.footer.value).toBeNull();
});
