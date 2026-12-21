import { mount } from "@vue/test-utils";
import { describe, expect, it } from "vitest";
import FormField from "./FormField.vue";

describe("FormField", () => {
  it("shows its error under the control and hands the control the id to describe itself by", () => {
    const wrapper = mount(FormField, { props: { label: "Name", error: "Required" }, slots: { default: `<template #default="{ describedBy }"><input :aria-describedby="describedBy" /></template>` } });
    const alert = wrapper.get('[role="alert"]');
    expect(alert.text()).toBe("Required");
    expect(wrapper.get("input").attributes("aria-describedby")).toBe(alert.attributes("id"));
  });
  it("says nothing by itself in a form that moves the focus to the first field to fix", () => {
    const wrapper = mount(FormField, { props: { label: "Name", error: "Required", quiet: true }, slots: { default: `<template #default="{ describedBy }"><input :aria-describedby="describedBy" /></template>` } });
    expect(wrapper.find('[role="alert"]').exists()).toBe(false);
    expect(wrapper.get(`[id="${wrapper.get("input").attributes("aria-describedby")}"]`).text()).toBe("Required");
  });
  it("folds the error away instead of dropping it", async () => {
    const wrapper = mount(FormField, { props: { label: "Name", error: "Required" }, slots: { default: "<input />" }, global: { stubs: { transition: false } } });
    const finish: (() => void)[] = [];
    wrapper.get("p").element.animate = (() => Object.assign(new EventTarget(), { addEventListener: (type: string, done: () => void) => { if (type === "finish") finish.push(done); } })) as never;
    await wrapper.setProps({ error: undefined });
    expect(wrapper.get("p").text()).toBe("Required");
    finish.forEach((done) => done());
    expect(wrapper.find("p").exists()).toBe(false);
  });
  it("renders no alert without an error", () => {
    expect(mount(FormField, { props: { label: "Name" }, slots: { default: "<input />" } }).find('[role="alert"]').exists()).toBe(false);
  });
});
