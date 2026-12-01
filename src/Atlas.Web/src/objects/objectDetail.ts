import { reactive, watch } from "vue";
import t from "../i18n/objects";
import { lazyComponent } from "../lazyComponent";
import LoadingSkeleton from "../components/LoadingSkeleton.vue";
import { boardDetailTabs, type BoardDetailTab } from "../boards/boardDetail";
import { useWorkspacePanel } from "../composables/useWorkspacePanel";
import { contactTypeId } from "../contacts/contactData";
import { liveObjects } from "./liveObjects";
import type { DetailRow, RelationsApi, UsageApi } from "./relationsApi";
import type { PersonMatch } from "../contacts/skillApi";

/**
 * The dock of one object (ContentDetail in the workspace panel, with the tabs of the board's object detail minus Popis): Obsah shows it
 * for a row, the tree for a reference node (a contact has no frame of its own). One panel exists, so its props are one object too.
 * `onOpen` opens a page or a board in the frame; `onFocus` (Ukázat v grafu) is there only where a graph is.
 * A contact is a person (docs/people-interaction-model.md §3.4): its own tabs Přehled · Aktivita (only with an account) · Výskyty · Diskuse,
 * and the dock's fixed footer (PersonDockFooter: Otevřít profil, Spravovat účet / Vytvořit účet).
 */
export interface ObjectDetailHandlers { api?: RelationsApi; usage?: UsageApi; onOpen: (id: string, typeId: string) => void; onFocus?: (id: string) => void }
/** A tab of the dock: the board's, and a person's own Aktivita and Výskyty (Použito na and Vazby in one). */
export type DetailTab = BoardDetailTab | "activity" | "mentions";

// Async, so Obsah and the tree do not load the relations graph and the editor's blocks before a dock opens; one wrapper keeps
// the identity objectDetailShown compares.
const ContentDetail = lazyComponent(() => import("../components/objects/ContentDetail.vue"), { loading: LoadingSkeleton });
const PersonDockFooter = lazyComponent(() => import("../components/contacts/PersonDockFooter.vue"));
const panel = useWorkspacePanel();
const tabs = boardDetailTabs.filter(tab => tab.id !== "description");
const personTab = (id: keyof typeof t.personTabs) => ({ id, get label() { return t.personTabs[id]; } });
/** A person's tabs; Aktivita only for the contact of an account. */
export const personTabs = (account: boolean) => (["overview", "activity", "mentions", "comments"] as const).filter(id => account || id !== "activity").map(personTab);
const isPerson = (row: DetailRow | null) => row?.typeId === contactTypeId;
const hasAccount = (row: DetailRow | null) => !!row && !!liveObjects.get(row.id)?.data?.directoryId;
/** The props the panel's ContentDetail is bound to. */
export const detail = reactive({ row: null as DetailRow | null, tab: "overview" as DetailTab, api: undefined as RelationsApi | undefined, usage: undefined as UsageApi | undefined, graph: false, onOpen: (() => {}) as ObjectDetailHandlers["onOpen"], onFocus: undefined as ObjectDetailHandlers["onFocus"],
  /** A person's dock: why they match the search that opened it, and whether it opens with the knowledge editor. */
  match: null as PersonMatch | null, editSkills: false });

export const objectDetailShown = () => panel.open.value && panel.content.value === ContentDetail;
export const hideObjectDetail = () => { if (objectDetailShown()) panel.hide(); };
/** The id of the object whose dock is open, for a list to mark its row. */
export const openDetailId = () => (objectDetailShown() ? detail.row?.id : undefined);
watch(() => panel.activeTab.value, tab => { if (objectDetailShown() && tab) detail.tab = tab as DetailTab; });
// A person opened before their contact was read (a tree node) gets Aktivita once it is known they have an account.
watch(() => isPerson(detail.row) && hasAccount(detail.row), account => { if (account && objectDetailShown()) panel.tabs.value = personTabs(true); });

/** `focus` false keeps the keyboard where it is (walking the graph with the arrows shows each node's dock); `tab` the one it opens at. */
export function showObjectDetail(row: DetailRow, handlers: ObjectDetailHandlers, focus = true, tab: DetailTab = "overview",
  person: { match?: PersonMatch | null; edit?: boolean; refocus?: boolean } = {}) {
  const shown = isPerson(row) ? personTabs(hasAccount(row)) : tabs;
  const at = shown.some(each => each.id === tab) ? tab : "overview";
  Object.assign(detail, { row, tab: at, api: handlers.api, usage: handlers.usage, onOpen: handlers.onOpen, onFocus: handlers.onFocus, graph: !!handlers.onFocus,
    match: person.match ?? null, editSkills: person.edit ?? false });
  panel.show({ label: t.detail, content: ContentDetail, props: detail, tabs: shown, activeTab: at, focus, refocus: person.refocus,
    footer: isPerson(row) ? PersonDockFooter : undefined });
}
