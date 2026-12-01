import { afterEach, expect, it, vi } from "vitest";
import { flushPromises, mount, type VueWrapper } from "@vue/test-utils";
import ContactSkillLine from "./ContactSkillLine.vue";
import type { ContactSkill, ContactSkills } from "../../contacts/skillApi";

let wrapper: VueWrapper | undefined;
afterEach(() => { wrapper?.unmount(); wrapper = undefined; });
const skill = (name: string, level: number | null, contextName?: string): ContactSkill =>
  ({ tagId: `t-${name}`, name, score: level, level, peers: 0, fewPeers: false, raters: [], evidence: 0, contextName });

it("shows the topics as chips, a product beside its topic and a level as labelled dots; Upravit znalosti asks for the editor", async () => {
  const contact = vi.fn(async () => ({ skills: [skill("Kubernetes", null), skill("Souhlasy", 4, "Portál pacienta")] }) as unknown as ContactSkills);
  wrapper = mount(ContactSkillLine, { props: { contactId: "c-1", api: { contact } } });
  await flushPromises();
  expect(wrapper.findAll(".contact-skill-line-chip").map(chip => chip.text())).toEqual(["Kubernetes", "Souhlasy · Portál pacienta"]);
  expect(wrapper.find("[role=img]").attributes("aria-label")).toBe("Úroveň 4 z 5: Pokročile (řeší i složité případy)");
  await wrapper.find("[data-skill-edit]").trigger("click");
  expect(wrapper.emitted("edit")).toEqual([["c-1"]]);
});
