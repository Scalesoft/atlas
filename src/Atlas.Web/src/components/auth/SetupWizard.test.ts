import { mount } from "@vue/test-utils";
import { expect, it } from "vitest";
import SetupWizard from "./SetupWizard.vue";
import type { SetupStatus } from "../../api";

it("says at the field what a step still needs and goes on only when it is complete", async () => {
  const form = { workspaceName: "", displayName: "", username: "", password: "", bootstrapToken: "" };
  const wrapper = mount(SetupWizard, { props: { status: { databaseReady: true, requiresSetup: true } as SetupStatus, form, step: 1, pending: false, error: "" } });
  await wrapper.get("form").trigger("submit");
  expect(wrapper.get('[role="alert"]').text()).toBe("Vyplňte toto pole.");
  expect(wrapper.emitted("update:step")).toBeUndefined();
  await wrapper.get("#sw-name").setValue("Wiki");
  expect(wrapper.find('[role="alert"]').exists()).toBe(false);
  await wrapper.get("form").trigger("submit");
  expect(wrapper.emitted("update:step")).toEqual([[2]]);
  wrapper.unmount();
});
