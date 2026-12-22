import { afterEach, expect, it, vi } from "vitest";
import { flushPromises, mount, type VueWrapper } from "@vue/test-utils";
import { defineComponent, h } from "vue";
import SkillListEditor from "./SkillListEditor.vue";
import { hasUnsavedWork } from "../../lib/unsavedWork";
import { createDirtyGuard, provideDirtyGuard } from "../settings/dirtyGuard";
import type { ContactSkill, ContactSkills } from "../../contacts/skillApi";

let wrapper: VueWrapper | undefined;
afterEach(() => { wrapper?.unmount(); wrapper = undefined; document.body.innerHTML = ""; });
const mine = (name: string, level: number | null): ContactSkill =>
  ({ tagId: `t-${name}`, name, score: level, peers: 0, fewPeers: false, raters: [], evidence: 0, mine: level, mineRecorded: true, myVisibility: "shared" });
const skills: ContactSkills = { contactId: "c-1", name: "Tomáš Kolář", self: true, suggested: [{ id: "k8s", name: "Kubernetes", people: 3 }], skills: [mine("C#", 4), mine("Scrum", null)] };

function editor() {
  const save = vi.fn(async (_id: string, _items: unknown[]) => skills);
  wrapper = mount(SkillListEditor, { props: { skills, api: { save, topics: vi.fn(async () => ({ items: [] })) } }, attachTo: document.body });
  return save;
}
const row = (name: string) => wrapper!.findAll("[data-skill-row]").find(each => each.attributes("aria-label") === name)!;

it("sets, changes and clears a level from the keyboard, walks the rows with the arrows, removes with Delete and saves only the changes with Ctrl+Enter", async () => {
  const save = editor();
  expect(wrapper!.get("[data-skill-save]").text()).toBe("Uložit");
  await row("C#").trigger("keydown", { key: "4" });
  // The same level again clears it: the level is never required.
  expect(row("C#").findAll(".skill-editor-level.on")).toHaveLength(0);
  await row("C#").trigger("keydown", { key: "ArrowRight" });
  expect(row("C#").findAll(".skill-editor-level.on")).toHaveLength(1);
  await row("C#").trigger("keydown", { key: "ArrowDown" });
  expect(document.activeElement).toBe(row("Scrum").element);
  await row("Scrum").trigger("keydown", { key: "Delete" });
  expect(wrapper!.findAll("[data-skill-row]")).toHaveLength(1);
  expect(wrapper!.get("[data-skill-save]").text()).toBe("Uložit 2 změny");
  await wrapper!.get("[data-skill-editor]").trigger("keydown", { key: "Enter", ctrlKey: true });
  await flushPromises();
  expect(save).toHaveBeenCalledWith("c-1", [
    { topic: "Scrum", context: null, remove: true },
    { topic: "C#", context: null, level: 1, note: null, visibility: "shared" }]);
  expect(wrapper!.emitted("saved")).toHaveLength(1);
});

it("adds several topics typed at once and a suggestion with one click; Esc with unsaved changes asks first", async () => {
  editor();
  await wrapper!.get("[data-skill-topic]").setValue("Docker 3, Kanban, ");
  expect(wrapper!.findAll("[data-skill-row]").map(each => each.attributes("aria-label"))).toEqual(["C#", "Scrum", "Docker", "Kanban"]);
  await flushPromises();
  expect((wrapper!.get("[data-skill-topic]").element as HTMLInputElement).value).toBe("");
  await wrapper!.findAll(".skill-editor-suggestions button").find(button => button.text().includes("Kubernetes"))!.trigger("click");
  expect(wrapper!.findAll("[data-skill-row]")).toHaveLength(5);
  await wrapper!.get("[data-skill-editor]").trigger("keydown", { key: "Escape" });
  expect(wrapper!.emitted("close")).toBeUndefined();
  expect(document.body.textContent).toContain("Neuložené změny");
});

it("holds unsaved levels for the surface it lives in: the question saves or discards them", async () => {
  const guard = createDirtyGuard();
  const save = vi.fn(async () => skills);
  wrapper = mount(defineComponent({
    setup() { provideDirtyGuard(guard); return () => h(SkillListEditor, { skills, api: { save, topics: vi.fn(async () => ({ items: [] })) } }); },
  }), { attachTo: document.body });
  await row("C#").trigger("keydown", { key: "2" });
  expect(guard.dirty.value).toBe(true);
  expect(guard.canSave.value).toBe(true);
  await guard.save();
  expect(save).toHaveBeenCalledTimes(1);
  guard.discard();
  await flushPromises();
  expect(guard.dirty.value).toBe(false);
  expect(row("C#").findAll(".skill-editor-level.on")).toHaveLength(4);
  wrapper.unmount();
  // Without such a surface (the contact's dock) the tab asks before it closes.
  editor();
  await row("C#").trigger("keydown", { key: "2" });
  expect(hasUnsavedWork()).toBe(true);
});
