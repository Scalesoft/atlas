import { afterEach, expect, it, vi } from "vitest";
import { installCoveringStep } from "./coveringStep";

/** A window with a history of addresses: a step fires what a browser does (currententrychange, popstate, hashchange), in that order. */
function browser(addresses: string[], withNavigation = true) {
  let index = addresses.length - 1;
  const win = new EventTarget() as EventTarget & { navigation?: EventTarget & { currentEntry: object }; history: { go(steps: number): void } };
  const entry = (at: number) => ({ index: at, url: addresses[at] });
  const step = (to: number, navigationType: string) => {
    const from = entry(index);
    index = to;
    navigation.currentEntry = entry(index);
    navigation.dispatchEvent(Object.assign(new Event("currententrychange"), { from, navigationType }));
    win.dispatchEvent(new Event("popstate"));
    win.dispatchEvent(new Event("hashchange"));
  };
  const navigation = Object.assign(new EventTarget(), { currentEntry: entry(index) as object });
  if (withNavigation) win.navigation = navigation;
  win.history = { go: steps => step(index + steps, "traverse") };
  return { win: win as unknown as Window, address: () => addresses[index], go: (steps: number) => win.history.go(steps),
    link: (address: string) => { addresses.splice(index + 1, Infinity, address); step(index + 1, "push"); } };
}
let remove: (() => void) | undefined;
afterEach(() => { remove?.(); remove = undefined; });
function install(site: ReturnType<typeof browser>, covered = true) {
  const close = vi.fn(() => { const was = covered; covered = false; return was; });
  remove = installCoveringStep(close, site.win);
  const seen: string[] = [];
  for (const type of ["popstate", "hashchange"]) site.win.addEventListener(type, () => seen.push(`${type} ${site.address()}`));
  return { close, seen };
}

it("closes the covering on Back and stays at the address, unseen by the views; the next Back goes", () => {
  const site = browser(["https://a.test/#/one", "https://a.test/#/two"]), { close, seen } = install(site);
  site.go(-1);
  expect(close).toHaveBeenCalledOnce();
  expect(site.address()).toBe("https://a.test/#/two");
  expect(seen).toEqual([]);
  site.go(-1);
  expect(seen).toEqual(["popstate https://a.test/#/one", "hashchange https://a.test/#/one"]);
});

it("puts Forward back the same way", () => {
  const site = browser(["https://a.test/#/one", "https://a.test/#/two"]);
  site.go(-1);
  install(site);
  site.go(1);
  expect(site.address()).toBe("https://a.test/#/one");
});

it("lets a followed link through, with the covering closed", () => {
  const site = browser(["https://a.test/#/one"]), { close, seen } = install(site);
  site.link("https://a.test/#/two");
  expect(close).toHaveBeenCalledOnce();
  expect(seen).toEqual(["popstate https://a.test/#/two", "hashchange https://a.test/#/two"]);
});

it("closes and goes on in a browser that does not tell the direction", () => {
  const site = browser(["https://a.test/#/one", "https://a.test/#/two"], false), { close, seen } = install(site);
  site.go(-1);
  expect(close).toHaveBeenCalledOnce();
  expect(seen).toHaveLength(2);
});
