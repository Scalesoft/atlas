import { mount } from "@vue/test-utils";
import { expect, it } from "vitest";
import SetupWizard from "./SetupWizard.vue";
import type { SetupStatus } from "../../api";

it("says at the field what a step still needs and goes on only when it is complete", async () => {
  const form = { workspaceName: "", displayName: "", username: "", password: "", bootstrapToken: "" };
  const wrapper = mount(SetupWizard, { props: { status: { databaseReady: true, requiresSetup: true } as SetupStatus, form, step: 1, pending: false, error: "" } });
  await wrapper.get("form").trigger("submit");
  expect(wrapper.get(".sw-error").text()).toBe("Vyplňte toto pole.");
  expect(wrapper.get("#sw-name").attributes("aria-describedby")).toBe(wrapper.get(".sw-error").attributes("id"));
  expect(wrapper.emitted("update:step")).toBeUndefined();
  await wrapper.get("#sw-name").setValue("Wiki");
  expect(wrapper.find(".sw-error").exists()).toBe(false);
  await wrapper.get("form").trigger("submit");
  expect(wrapper.emitted("update:step")).toEqual([[2]]);
  wrapper.unmount();
});

it("moves the keyboard to the first field to fix instead of announcing all of them at once", async () => {
  const form = { workspaceName: "Wiki", displayName: "", username: "", password: "", bootstrapToken: "" };
  const wrapper = mount(SetupWizard, { props: { status: { databaseReady: true, requiresSetup: true, bootstrapTokenRequired: true } as SetupStatus, form, step: 2, pending: false, error: "" }, attachTo: document.body });
  await wrapper.get("form").trigger("submit");
  expect(wrapper.findAll(".sw-error")).toHaveLength(4);
  expect(wrapper.find('[role="alert"]').exists()).toBe(false);
  expect(document.activeElement).toBe(wrapper.get("#sw-display-name").element);
  wrapper.unmount();
});
