// @vitest-environment node
import { afterEach, describe, expect, it, vi } from "vitest";
import { ApiError, clearCsrf } from "./api";
import { forgetPageSourceBackups, pageSourceApi, pageSourceFailure } from "./pageSource";
import { pageSourceBackup } from "./editor/pageSourceBackup";

afterEach(() => { vi.unstubAllGlobals(); clearCsrf(); });

describe("page source endpoint", () => {
  it("replaces the page with PUT /api/pages/{id}/source", async () => {
    const fetch = vi.fn(async (input: unknown) => String(input) === "/api/auth/csrf"
      ? new Response(JSON.stringify({ token: "csrf" }))
      : new Response(JSON.stringify({ id: "page 1", version: 3 })));
    vi.stubGlobal("fetch", fetch);
    const signal = new AbortController().signal;
    await expect(pageSourceApi.replace("page 1", { contentJson: "{}", markdown: "# A", expectedVersion: 2 }, signal)).resolves.toMatchObject({ version: 3 });
    const [path, init] = fetch.mock.calls.at(-1)! as unknown as [string, RequestInit];
    expect(path).toBe("/api/pages/page%201/source");
    expect(init.method).toBe("PUT");
    expect(init.signal).toBe(signal);
    expect(JSON.parse(init.body as string)).toEqual({ contentJson: "{}", markdown: "# A", expectedVersion: 2 });
    expect(new Headers(init.headers).get("X-CSRF-TOKEN")).toBe("csrf");
  });
  it("maps server refusals to draft outcomes", () => {
    expect(pageSourceFailure(new ApiError(409, "Stránku mezitím změnil jiný uživatel."))).toEqual({ ok: false, reason: "conflict" });
    expect(pageSourceFailure(new ApiError(409, "Živé úpravy", "collaboration_unsaved"))).toEqual({ ok: false, reason: "live-edits" });
    expect(pageSourceFailure(new ApiError(409, "Přesunuto", "space_changed"))).toEqual({ ok: false, reason: "conflict" });
    expect(pageSourceFailure(new ApiError(403, "Zdroj stránky může upravit pouze správce prostoru."))).toEqual({ ok: false, reason: "error", message: "Zdroj stránky může upravit pouze správce prostoru." });
    expect(pageSourceFailure(new Error("offline"))).toEqual({ ok: false, reason: "error", message: "offline" });
  });
});

describe("unsaved page source drafts kept in this browser", () => {
  /** localStorage as the browser gives it: items by key, enumerable by index. */
  function storage() {
    const items = new Map<string, string>();
    return {
      items, get length() { return items.size; }, key: (index: number) => [...items.keys()][index] ?? null,
      getItem: (key: string) => items.get(key) ?? null, setItem: (key: string, value: string) => { items.set(key, value); }, removeItem: (key: string) => { items.delete(key); },
    };
  }

  it("keeps a draft per account and page, ignores a damaged one and forgets them all on sign-out", () => {
    const local = storage(); vi.stubGlobal("localStorage", local);
    const mine = pageSourceBackup(() => "jana", () => "page-1");
    mine.save({ text: "Upraveno", base: "Původní", savedAt: 5 });
    expect(mine.load()).toEqual({ text: "Upraveno", base: "Původní", savedAt: 5 });
    // Another account in the same browser, or the same account on another page, finds nothing.
    expect(pageSourceBackup(() => "petr", () => "page-1").load()).toBeUndefined();
    expect(pageSourceBackup(() => "jana", () => "page-2").load()).toBeUndefined();
    // No account or page yet: nothing is read or written.
    pageSourceBackup(() => undefined, () => "page-1").save({ text: "x", base: "y", savedAt: 1 });
    expect(local.items.size).toBe(1);
    local.setItem("atlas.pageSourceBackup:jana:page-3", "{not json");
    expect(pageSourceBackup(() => "jana", () => "page-3").load()).toBeUndefined();
    mine.save(undefined);
    expect(mine.load()).toBeUndefined();
    mine.save({ text: "Znovu", base: "Původní", savedAt: 6 });
    local.setItem("atlas.theme", "dark");
    forgetPageSourceBackups();
    expect([...local.items.keys()]).toEqual(["atlas.theme"]);
  });
});
