// @vitest-environment node
import { expect, it, vi } from "vitest";
import type { ObjectListener, ViewHandle } from "../live/viewSession";
import { createContactApi, linkedSnapshot } from "./contactApi";

const ids = ["a1b2c3d4-0000-4000-8000-000000000001", "a1b2c3d4-0000-4000-8000-000000000002", "a1b2c3d4-0000-4000-8000-000000000003"] as const;
function fake(items: Record<string, unknown>) {
  const post = vi.fn(async (_path: string, _body: unknown) => ({ items }));
  return { post, api: createContactApi({ get: vi.fn(), post: post as <T>(path: string, body: unknown) => Promise<T> }) };
}

it("asks for every id of one tick in one request and keeps the answers", async () => {
  const { post, api } = fake({ [ids[0]]: { state: "ok", contact: { name: "Jana" } }, [ids[1].toUpperCase()]: { state: "trashed" } });
  const [first, second, third] = await Promise.all([api.live(ids[0]), api.live(ids[1]), api.live(ids[2]), api.live(ids[0].toUpperCase())]);
  expect(post).toHaveBeenCalledOnce();
  expect(post).toHaveBeenCalledWith("/contacts/live", { ids: [ids[0], ids[1], ids[2]] });
  expect(first).toEqual({ state: "ok", contact: { name: "Jana" } });
  expect(second).toEqual({ state: "trashed" });
  // An id the server did not answer is gone.
  expect(third).toEqual({ state: "missing" });
  await api.live(ids[0]);
  expect(post).toHaveBeenCalledOnce();
  api.forget(ids[0]);
  await api.live(ids[0]);
  expect(post).toHaveBeenCalledTimes(2);
});

it("follows a merged contact to the one it went into", async () => {
  const { api } = fake({ [ids[0]]: { state: "ok", contactId: ids[1], contact: { name: "Jana", phones: ["+420777123456"] } } });
  expect(await api.live(ids[0])).toEqual({ state: "ok", contact: { name: "Jana", phones: ["+420777123456"], objectId: ids[1] } });
});

it("fails the callers of a failed request and asks again next time; an aborted caller stops waiting", async () => {
  const post = vi.fn().mockRejectedValueOnce(new Error("500")).mockResolvedValue({ items: { [ids[0]]: { state: "hidden" } } });
  const api = createContactApi({ get: vi.fn(), post });
  await expect(api.live(ids[0])).rejects.toThrow("500");
  expect(await api.live(ids[0])).toEqual({ state: "hidden" });
  const controller = new AbortController();
  api.forget();
  const waiting = api.live(ids[0], { signal: controller.signal });
  controller.abort();
  await expect(waiting).rejects.toBeDefined();
});

it("follows a contact a page shows through the page's view session: a change asks again, the answer is kept while it is followed", async () => {
  vi.useFakeTimers();
  try {
    const listeners: ObjectListener[] = [], close = vi.fn(), stop = vi.fn();
    const open = vi.fn((_key: string) => ({ watch: (_id: string, listener: ObjectListener) => { listeners.push(listener); return stop; }, close }) as unknown as ViewHandle);
    const post = vi.fn(async () => ({ items: { [ids[0]]: { state: "ok", contact: { name: "Jana" } } } }));
    const api = createContactApi({ get: vi.fn(), post: post as <T>(path: string, body: unknown) => Promise<T> }, () => ({ open }));
    const controller = new AbortController(), changed = vi.fn();
    await api.live(ids[0]);
    api.watch(ids[0].toUpperCase(), "page:" + ids[2], changed, controller.signal);
    expect(open).toHaveBeenCalledWith("page:" + ids[2]);
    // Followed, the answer does not age with the 30 s: the view tells of a change.
    vi.advanceTimersByTime(60_000);
    await api.live(ids[0]);
    expect(post).toHaveBeenCalledOnce();
    // A change of the contact (or news the server is ahead) forgets it and tells the card, which asks again.
    listeners[0]!.changed!({}, 3);
    expect(changed).toHaveBeenCalledOnce();
    await api.live(ids[0]);
    expect(post).toHaveBeenCalledTimes(2);
    listeners[0]!.missed!(4);
    expect(changed).toHaveBeenCalledTimes(2);
    controller.abort();
    expect([stop.mock.calls.length, close.mock.calls.length]).toEqual([1, 1]);
    // No longer followed, an old answer is asked for again.
    vi.advanceTimersByTime(60_000);
    await api.live(ids[0]);
    expect(post).toHaveBeenCalledTimes(3);
  } finally {
    vi.useRealTimers();
  }
});

it("follows a contact from the version the page read, so a change before the view's join is news", async () => {
  const watch = vi.fn((_id: string, _listener: ObjectListener, _version?: number) => () => {});
  const open = vi.fn(() => ({ watch, close: vi.fn() }) as unknown as ViewHandle);
  const api = createContactApi({ get: vi.fn(), post: vi.fn() }, () => ({ open }));
  // A merged contact's version is its target's, not of the id the page follows.
  api.seed({ [ids[0]]: { state: "ok", contact: { name: "Jana" }, version: 7 }, [ids[1]]: { state: "ok", contactId: ids[2], contact: { name: "Petr" }, version: 3 } });
  const controller = new AbortController();
  api.watch(ids[0].toUpperCase(), "page:" + ids[2], vi.fn(), controller.signal);
  api.watch(ids[1], "page:" + ids[2], vi.fn(), controller.signal);
  expect(watch.mock.calls.map(call => [call[0], call[2]])).toEqual([[ids[0], 7], [ids[1], undefined]]);
  controller.abort();
});

it("keeps the page's own role, kind and account on a linked snapshot", () => {
  const snapshot = { name: "Jan", role: "PM projektu", kind: "internal" as const, internalUser: { id: "u1", name: "Jan" }, phones: ["1"] };
  expect(linkedSnapshot(snapshot, ids[0], { name: "Jan Novák", phones: ["+420777123456"], emails: ["jan@example.cz"] }))
    .toEqual({ name: "Jan Novák", role: "PM projektu", kind: "internal", internalUser: { id: "u1", name: "Jan" }, phones: ["+420777123456"], emails: ["jan@example.cz"], objectId: ids[0] });
});
