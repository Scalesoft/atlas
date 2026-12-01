import { describe, expect, it } from "vitest";
import type { PageRequirement } from "./requirementModel";
import type { OutlineEntry } from "./requirementOverview";
import { awaitedOf, blockerOf, blockerRecord, dealUnits, kanbanColumns, kanbanLanes, movedCards, placeOf, stepColumn, wordRoom } from "./requirementKanban";
import { requirementDefaults, type RequirementAttributes } from "./requirementTypes";

const item = (id: string, attrs: Partial<RequirementAttributes> = {}): PageRequirement =>
  ({ id, title: id, ancestors: [], attrs: { ...requirementDefaults, key: id, ...attrs } });

// Two sections, the words „k ověření“ twice, „eskalováno“, „předáno“ and „u dodavatele“ once each (the fourth word stays a chip).
const page = [
  item("ssl", { state: "waiting_for_input", party: "IT nemocnice" }), item("install", { state: "planned", party: "Tým" }),
  item("dns", { state: "done", stateLabel: "předáno", party: "IT nemocnice" }), item("pilot", { state: "in_progress", stateLabel: "k ověření" }),
  item("templates", { state: "blocked", stateLabel: "eskalováno" }), item("sablona", { state: "in_progress", stateLabel: "K ověření " }),
  item("konektor", { state: "waiting_for_input", stateLabel: "u dodavatele", requires: "ssl,dns" }), item("archiv", { state: "not_applicable", stateLabel: "zrušeno" }),
];
const entries: OutlineEntry[] = [{ heading: "Portál", level: 1 }, { block: "ssl" }, { block: "install" }, { block: "dns" },
  { heading: "Dotazníky", level: 1 }, { block: "pilot" }, { block: "templates" }, { block: "sablona" }, { block: "konektor" }, { block: "archiv" }];

describe("requirements Kanban", () => {
  it("puts the three words most in use after their states and keeps the others in their state's column", () => {
    const columns = kanbanColumns(page);
    expect(columns.map(column => column.id)).toEqual(["planned", "waiting_for_input", "blocked", "blocked:eskalováno", "in_progress", "in_progress:k ověření", "done", "done:předáno"]);
    expect(placeOf(columns, page.find(each => each.id === "sablona")!)).toBe("in_progress:k ověření");
    expect(placeOf(columns, page.find(each => each.id === "konektor")!)).toBe("waiting_for_input");
    expect(kanbanColumns(page, 1).filter(column => column.word).map(column => column.word)).toEqual(["k ověření"]);
    expect(kanbanColumns(page, 0)).toHaveLength(5);
  });

  it("gives way to the room: words first, then one column at a time below five states", () => {
    expect([903, 904, 1087, 1318, 1798, 3000].map(wordRoom)).toEqual([-1, 0, 0, 2, 3, 3]);
  });

  it("steps a card to the neighbour column, a word column included, and nowhere past the ends", () => {
    const columns = kanbanColumns(page);
    expect(stepColumn(columns, page[3]!, 1)?.id).toBe("done");
    expect(stepColumn(columns, page[0]!, -1)?.id).toBe("planned");
    expect(stepColumn(columns, page[1]!, -1)).toBeUndefined();
    expect(stepColumn(columns, page[7]!, 1)).toBeUndefined();
  });

  it("lays lanes by section, by party or none, in the document's order", () => {
    expect(kanbanLanes(page, "section", entries).map(lane => [lane.label, lane.items.length])).toEqual([["Portál", 3], ["Dotazníky", 5]]);
    expect(kanbanLanes(page, "party", entries).map(lane => lane.label)).toEqual(["IT nemocnice", "Tým", ""]);
    expect(kanbanLanes(page, "", entries)).toHaveLength(1);
  });

  it("reads who blocks from the record „Blokováno: kdo — co“ and writes it back the same way", () => {
    expect(blockerOf("IT nemocnice — chybí certifikát")).toEqual({ who: "IT nemocnice", reason: "chybí certifikát" });
    expect(blockerOf("chybí certifikát")).toEqual({ who: "", reason: "chybí certifikát" });
    expect(blockerOf("Blokováno: IT nemocnice — chybí certifikát").who).toBe("IT nemocnice");
    expect(blockerRecord(" IT nemocnice ", "chybí certifikát")).toBe("IT nemocnice — chybí certifikát");
    expect(blockerRecord("", "chybí certifikát")).toBe("chybí certifikát");
  });

  it("knows what a card waits for and which cards an update moved", () => {
    expect(awaitedOf(page).get("konektor")?.map(each => each.id)).toEqual(["ssl"]);
    const after = page.map(each => each.id === "ssl" ? item("ssl", { ...each.attrs, state: "done" }) : each.id === "pilot" ? item("pilot", { ...each.attrs, stateLabel: "" }) : each);
    expect(movedCards(page, after)).toEqual([{ id: "ssl", state: "done", word: "" }, { id: "pilot", state: "in_progress", word: "" }]);
  });

  it("deals up to eight cards one by one and from nine on a group per column", () => {
    expect(dealUnits([1, 2, 3], () => "x")).toEqual([[1], [2], [3]]);
    const ten = Array.from({ length: 10 }, (_, index) => index);
    expect(dealUnits(ten, card => card % 2)).toEqual([[0, 2, 4, 6, 8], [1, 3, 5, 7, 9]]);
  });
});
