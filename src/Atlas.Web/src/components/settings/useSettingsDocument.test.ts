import { describe, expect, it, vi } from "vitest";
import { defineComponent, h, ref } from "vue";
import { flushPromises, mount } from "@vue/test-utils";
import { ApiError } from "../../api";
import { mergeDraft, useSettingsDocument, type SettingsDocument, type SettingsDocumentOptions } from "./useSettingsDocument";

// The page tests pin what each page shows. These pin the lifecycle itself, once, with a fake whose
// requests the test answers by hand, so that the order of events is under its control.
interface Doc {
  version: string;
  name: string;
  note?: string;
}
interface Pending<T> {
  resolve: (value: T) => void;
  reject: (failure: unknown) => void;
  promise: Promise<T>;
}
function pending<T>(): Pending<T> {
  let resolve!: Pending<T>["resolve"];
  let reject!: Pending<T>["reject"];
  const promise = new Promise<T>((done, fail) => ((resolve = done), (reject = fail)));
  return { resolve, reject, promise };
}

function mountDocument(extra: Partial<SettingsDocumentOptions<Doc>> = {}) {
  const name = ref(""), note = ref("");
  const loads: (Pending<Doc> & { signal: AbortSignal })[] = [];
  const saves: (Pending<Doc> & { expectedVersion: string; name: string })[] = [];
  let doc!: SettingsDocument<Doc>;
  const wrapper = mount(defineComponent({
    setup() {
      doc = useSettingsDocument<Doc>({
        load: (signal) => {
          const request = Object.assign(pending<Doc>(), { signal });
          loads.push(request);
          return request.promise;
        },
        save: (current) => {
          const request = Object.assign(pending<Doc>(), { expectedVersion: current.version, name: name.value });
          saves.push(request);
          return request.promise;
        },
        fill: (current) => { name.value = current.name; note.value = current.note ?? ""; },
        dirty: (current) => name.value !== current.name || note.value !== (current.note ?? ""),
        draft: { name, note },
        label: ([field]) => (field === "name" ? "Název" : "Poznámka"),
        ...extra,
      });
      return () => h("div");
    },
  }));
  return { name, note, loads, saves, wrapper, doc: () => doc };
}
/** A page that has loaded `v1` and whose draft was edited. */
async function loaded(extra: Partial<SettingsDocumentOptions<Doc>> = {}) {
  const page = mountDocument(extra);
  const doc = page.doc();
  void doc.load();
  page.loads[0]!.resolve({ version: "v1", name: "Atlas" });
  await flushPromises();
  page.name.value = "Wiki";
  return { ...page, doc };
}
const conflict = () => new ApiError(409, "Změněno jiným správcem");

describe("useSettingsDocument", () => {
  it("loads the document into the draft, and a failed load shows its message and its failure until the next load starts", async () => {
    const { doc, name, loads } = await loaded();
    expect(doc.saved.value).toEqual({ version: "v1", name: "Atlas" });
    expect(doc.loading.value).toBe(false);
    expect(doc.dirty.value).toBe(true);
    doc.reset();
    expect(name.value).toBe("Atlas");
    expect(doc.dirty.value).toBe(false);

    void doc.load();
    expect(doc.loading.value).toBe(true);
    loads[1]!.reject(new ApiError(500, "Server neodpovídá"));
    await flushPromises();
    expect(doc.loadError.value).toBe("Server neodpovídá");
    expect(doc.loadFailure.value).toBeInstanceOf(ApiError);
    expect(doc.loading.value).toBe(false);
    void doc.load();
    expect(doc.loadError.value).toBe("");
    expect(doc.loadFailure.value).toBeUndefined();
  });

  it("saves the draft with the version it loaded and takes the answer as the new document", async () => {
    const onSaved = vi.fn();
    const { doc, name, saves } = await loaded({ onSaved });
    void doc.save();
    void doc.save();
    expect(doc.saving.value).toBe(true);
    // A second click while the request runs sends nothing.
    expect(saves).toHaveLength(1);
    expect(saves[0]).toMatchObject({ expectedVersion: "v1", name: "Wiki" });
    saves[0]!.resolve({ version: "v2", name: "Wiki!" });
    await flushPromises();
    expect(doc.saved.value).toEqual({ version: "v2", name: "Wiki!" });
    expect(name.value).toBe("Wiki!");
    expect(doc.dirty.value).toBe(false);
    expect(doc.saving.value).toBe(false);
    expect(onSaved).toHaveBeenCalledWith({ version: "v2", name: "Wiki!" });
  });

  it("does not report a stored save as failed when onSaved throws", async () => {
    const { doc, saves } = await loaded({ onSaved: () => { throw new Error("Obsluha selhala"); } });
    const done = doc.save();
    saves[0]!.resolve({ version: "v2", name: "Wiki!" });
    await expect(done).rejects.toThrow("Obsluha selhala");
    expect(doc.saved.value).toEqual({ version: "v2", name: "Wiki!" });
    expect(doc.saveError.value).toBe("");
    expect(doc.conflict.value).toBe("");
    expect(doc.saving.value).toBe(false);
  });

  it("keeps the draft and the message when a save fails", async () => {
    const onSaved = vi.fn();
    const { doc, name, saves } = await loaded({ onSaved });
    void doc.save();
    saves[0]!.reject(new ApiError(500, "Uložení se nezdařilo"));
    await flushPromises();
    expect(doc.saveError.value).toBe("Uložení se nezdařilo");
    expect(doc.conflict.value).toBe("");
    expect(doc.saving.value).toBe(false);
    expect(name.value).toBe("Wiki");
    expect(doc.dirty.value).toBe(true);
    expect(onSaved).not.toHaveBeenCalled();
  });

  /** The save that is running meets version `fresh`, stored by someone else meanwhile. */
  async function meet({ saves, loads }: Awaited<ReturnType<typeof loaded>>, fresh: Doc) {
    saves.at(-1)!.reject(conflict());
    await flushPromises();
    loads.at(-1)!.resolve(fresh);
    await flushPromises();
  }

  it("after 409 takes the current version, keeps only what the person changed and saves over that version", async () => {
    const page = await loaded();
    const { doc, name, note, saves } = page;
    void doc.save();
    await meet(page, { version: "v2", name: "Atlas", note: "od jiného správce" });
    expect(doc.saved.value!.version).toBe("v2");
    expect([name.value, note.value]).toEqual(["Wiki", "od jiného správce"]);
    expect(doc.dirty.value).toBe(true);
    expect(doc.saving.value).toBe(false);
    expect(doc.conflict.value).toContain("Uložte");
    // Nobody else touched the name, so no field is named.
    expect(doc.conflict.value).not.toContain("Název");
    expect(doc.saveError.value).toContain("Neuloženo");

    void doc.save();
    expect(doc.conflict.value).toBe("");
    expect(saves[1]).toMatchObject({ expectedVersion: "v2", name: "Wiki" });
  });

  it("names the field both changed and leaves the person's value in it, to be chosen by saving or thrown away", async () => {
    const page = await loaded();
    const { doc, name, note } = page;
    void doc.save();
    await meet(page, { version: "v2", name: "Jiný název", note: "od jiného správce" });
    expect(name.value).toBe("Wiki");
    expect(doc.conflict.value).toContain("Název");
    expect(doc.conflict.value).not.toContain("Poznámka");

    doc.discardAfterConflict();
    expect(doc.conflict.value).toBe("");
    expect(doc.saveError.value).toBe("");
    expect([name.value, note.value]).toEqual(["Jiný název", "od jiného správce"]);
    expect(doc.dirty.value).toBe(false);
  });

  it("has nothing left to save when the other person made the same change", async () => {
    const page = await loaded();
    void page.doc.save();
    await meet(page, { version: "v2", name: "Wiki" });
    expect(page.doc.dirty.value).toBe(false);
    expect(page.doc.conflict.value).toBe("");
  });

  it("shows the server's reason of a 409 that is no other version, and keeps the draft when the current version cannot be read", async () => {
    const page = await loaded();
    const { doc, name, loads, saves } = page;
    void doc.save();
    await meet(page, { version: "v1", name: "Atlas" });
    expect(doc.conflict.value).toBe("");
    expect(doc.saveError.value).toBe("Změněno jiným správcem");

    void doc.save();
    saves.at(-1)!.reject(conflict());
    await flushPromises();
    loads.at(-1)!.reject(new ApiError(503, "Server neodpovídá"));
    await flushPromises();
    expect(name.value).toBe("Wiki");
    expect(doc.saved.value!.version).toBe("v1");
    expect(doc.loadError.value).toBe("");
    expect(doc.saveError.value).toBe("Změněno jiným správcem");
    expect(doc.saving.value).toBe(false);
  });

  it("refuses a save before anything is sent when the page says so, and leaves the conflict note alone", async () => {
    let refusal: string | undefined;
    const { doc, saves } = await loaded({ beforeSave: () => refusal });
    doc.conflict.value = "Mezitím uložil někdo jiný.";

    refusal = "Opravte zvýrazněná pole.";
    await doc.save();
    expect(saves).toHaveLength(0);
    expect(doc.saveError.value).toBe("Opravte zvýrazněná pole.");
    expect(doc.saving.value).toBe(false);
    expect(doc.conflict.value).not.toBe("");

    refusal = undefined;
    void doc.save();
    expect(saves).toHaveLength(1);
    expect(doc.saveError.value).toBe("");
  });

  it("leaves nothing of a load that a newer load has replaced (document, draft, error, failure) and aborts it", async () => {
    // A load can start while an earlier one still runs (a retry, Načíst znovu). Whatever the older one
    // answers, late and in either way, must not show in any state the composable exposes.
    const { doc, name, loads } = await loaded();
    void doc.load();
    void doc.load();
    expect(loads[1]!.signal.aborted).toBe(true);
    loads[2]!.resolve({ version: "v3", name: "Nový" });
    loads[1]!.resolve({ version: "v2", name: "Starý" });
    await flushPromises();
    expect(doc.saved.value).toEqual({ version: "v3", name: "Nový" });
    expect(name.value).toBe("Nový");
    expect(doc.loading.value).toBe(false);

    void doc.load();
    void doc.load();
    loads[3]!.reject(new ApiError(500, "Starý konec"));
    await flushPromises();
    expect(doc.loadError.value).toBe("");
    expect(doc.loadFailure.value).toBeUndefined();
    expect(doc.loading.value).toBe(true);
    loads[4]!.resolve({ version: "v4", name: "Nejnovější" });
    await flushPromises();
    expect(doc.saved.value).toEqual({ version: "v4", name: "Nejnovější" });
    expect(doc.loading.value).toBe(false);
  });

  it("starts no load once the page is gone", async () => {
    const page = mountDocument();
    page.wrapper.unmount();
    await page.doc().load();
    expect(page.loads).toHaveLength(0);
    expect(page.doc().saved.value).toBeUndefined();
  });

  it("aborts a load that is still running when the page goes away and does not adopt its answer", async () => {
    const page = mountDocument();
    void page.doc().load();
    page.wrapper.unmount();
    expect(page.doc().isDisposed()).toBe(true);
    expect(page.loads[0]!.signal.aborted).toBe(true);
    page.loads[0]!.resolve({ version: "v1", name: "Atlas" });
    await flushPromises();
    expect(page.doc().saved.value).toBeUndefined();
    expect(page.name.value).toBe("");
  });

  it.each([
    ["is stored", (save: Pending<Doc>) => save.resolve({ version: "v2", name: "Wiki" })],
    ["fails", (save: Pending<Doc>) => save.reject(conflict())],
  ])("does not adopt, report or announce a save that %s after the page is gone", async (_, answer) => {
    const onSaved = vi.fn();
    const { doc, saves, wrapper } = await loaded({ onSaved });
    void doc.save();
    wrapper.unmount();
    answer(saves[0]!);
    await flushPromises();
    expect(doc.saved.value!.version).toBe("v1");
    expect(doc.conflict.value).toBe("");
    expect(doc.saveError.value).toBe("");
    expect(onSaved).not.toHaveBeenCalled();
  });
});

describe("mergeDraft", () => {
  it("merges lists held by key field by field: added, removed and changed by either side", () => {
    const both: string[] = [];
    const base = { a: { on: true, days: 1 }, b: { on: true }, c: { on: true } };
    const mine = { a: { on: false, days: 1 }, c: { on: true }, mine: { on: true } };
    const theirs = { a: { on: true, days: 7 }, b: { on: true }, theirs: { on: true } };
    expect(mergeDraft(base, mine, theirs, (path) => both.push(path.join("."))))
      .toEqual({ a: { on: false, days: 7 }, theirs: { on: true }, mine: { on: true } });
    expect(both).toEqual([]);
    expect(mergeDraft(base, { ...base, b: undefined }, { ...base, b: { on: false } }, (path) => both.push(path.join(".")))).toEqual({ a: base.a, c: base.c });
    expect(both).toEqual(["b"]);
  });
});
