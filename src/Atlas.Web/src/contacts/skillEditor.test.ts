// @vitest-environment node
import { describe, expect, it } from "vitest";
import { changesOf, newRow, parseTopics, rowsOf, undoOf } from "./skillEditor";
import type { ContactSkill } from "./skillApi";

const mine = (name: string, level: number | null, extra: Partial<ContactSkill> = {}): ContactSkill =>
  ({ tagId: `t-${name}`, name, score: null, peers: 0, fewPeers: false, raters: [], evidence: 0, mine: level, mineRecorded: true, myVisibility: "shared", ...extra });

describe("the knowledge editor's rows", () => {
  it("reads several topics at once with an optional trailing level", () => {
    expect(parseTopics("C# 4, Docker 3; Scrum\nInformované souhlasy 5")).toEqual([
      { topic: "C#", level: 4 }, { topic: "Docker", level: 3 }, { topic: "Scrum", level: null }, { topic: "Informované souhlasy", level: 5 }]);
    expect(parseTopics("Windows 11")).toEqual([{ topic: "Windows 11", level: null }]);
  });

  it("sends only what changed, a renamed record as a removal and a new one, and undoes exactly that", () => {
    const rows = rowsOf([mine("C#", 4), mine("Scrum", null), mine("Souhlasy", 3, { contextName: "Portál" }), mine("Vue", 2)]);
    expect(changesOf(rows, [])).toEqual([]);
    rows[0]!.level = 5;
    rows[1]!.topic = "Kanban";
    const removed = [rows[3]!];
    const kept = [rows[0]!, rows[1]!, rows[2]!, newRow("Docker", null, "shared")];
    expect(changesOf(kept, removed)).toEqual([
      { topic: "Vue", context: null, remove: true },
      { topic: "Scrum", context: null, remove: true },
      { topic: "C#", context: null, level: 5, note: null, visibility: "shared" },
      { topic: "Kanban", context: null, level: null, note: null, visibility: "shared" },
      { topic: "Docker", context: null, level: null, note: null, visibility: "shared" },
    ]);
    const undo = undoOf(kept, removed);
    expect(undo.filter(item => item.remove).map(item => item.topic)).toEqual(["Kanban", "Docker"]);
    expect(undo.filter(item => !item.remove).map(item => [item.topic, item.level])).toEqual([["C#", 4], ["Scrum", null], ["Vue", 2]]);
  });
});
