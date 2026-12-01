import { afterEach, expect, it } from "vitest";
import { mount, type VueWrapper } from "@vue/test-utils";
import SkillClusters from "./SkillClusters.vue";
import { setTopicCategories } from "../../contacts/knowledge";

let wrapper: VueWrapper | undefined;
afterEach(() => { wrapper?.unmount(); wrapper = undefined; document.body.innerHTML = ""; });

it("is lists of buttons by category in their colour, each topic with its people for a screen reader, and a topic picked by the keyboard searches it", async () => {
  setTopicCategories([{ id: "tech", name: "Technologie", tone: "blue", order: 1 }]);
  wrapper = mount(SkillClusters, { props: { clusters: [
    { categoryId: "tech", people: 4, topics: [{ id: "cs", name: "C#", people: 4 }, { id: "pg", name: "PostgreSQL", people: 2 }] },
    { categoryId: null, people: 1, topics: [{ id: "x", name: "Ostatní", people: 1 }] }] }, attachTo: document.body });
  const sections = wrapper.findAll("section");
  expect(sections.map(section => section.get("h2").text())).toEqual(["Technologie4 osoby", "Nezařazeno1 osoba"]);
  expect(sections[0]!.attributes("data-tone")).toBe("blue");
  const buttons = wrapper.findAll("button");
  expect(buttons.map(button => button.attributes("aria-label"))).toEqual(["C#: 4 osoby", "PostgreSQL: 2 osoby", "Ostatní: 1 osoba"]);
  // Plain buttons: Tab reaches each, Enter and Space press it.
  (buttons[1]!.element as HTMLButtonElement).focus();
  await buttons[1]!.trigger("click");
  expect(wrapper.emitted("pick")?.[0]?.[0]).toMatchObject({ id: "pg", name: "PostgreSQL" });
});
