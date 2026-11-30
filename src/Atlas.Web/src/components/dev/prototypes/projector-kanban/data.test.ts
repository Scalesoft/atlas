import { describe, expect, it } from "vitest";
import { addTo, agentMoves, applyMoves, lanesOf, moveTo, personMove, progressOf, sampleBoard } from "./data";

describe("prototype 5.3 Kanban rules", () => {
  it("a move changes the state only, keeps the state before „blokováno“ and drops the blocker on the way out", () => {
    const blocked = moveTo(sampleBoard(), "portal.install", "blocked");
    expect(blocked.find(item => item.key === "portal.install")).toMatchObject({ state: "blocked", previousState: "planned" });
    expect(blocked.map(item => item.key)).toEqual(sampleBoard().map(item => item.key));
    const out = moveTo(sampleBoard(), "dotazniky.sablony", "in_progress").find(item => item.key === "dotazniky.sablony")!;
    expect(out.state).toBe("in_progress");
    expect(out.blocker).toBeUndefined();
  });

  it("quick add writes a heading at the end of the lane's section, or of the document's last section", () => {
    const bySection = addTo(sampleBoard(), "Kontrola přístupů", "in_progress", "section", "Portál pacienta");
    const at = bySection.findIndex(item => item.title === "Kontrola přístupů");
    expect(bySection[at]).toMatchObject({ section: "Portál pacienta", state: "in_progress" });
    expect(bySection[at + 1]!.section).toBe("Strukturované dotazníky");
    expect(addTo(sampleBoard(), "Závěrečné předání", "planned", "", "").at(-1)).toMatchObject({ section: "Informované souhlasy" });
    expect(addTo(sampleBoard(), "  ", "planned", "", "")).toHaveLength(15);
  });

  it("the AI scene starts from the states it moves away from and lands where the scene says", () => {
    const before = new Map(sampleBoard().map(item => [item.key, item.state]));
    expect(agentMoves.every(move => before.get(move.key) !== move.state) && before.get(personMove.key) !== personMove.state).toBe(true);
    const after = applyMoves(sampleBoard(), [...agentMoves, personMove]);
    expect(progressOf(after)).toMatchObject({ done: 6, counts: { in_progress: 3 } });
  });

  it("counts done of all that apply and groups lanes in the document's order", () => {
    expect(progressOf(sampleBoard())).toMatchObject({ done: 3, all: 14 });
    expect(lanesOf(sampleBoard(), "section").map(lane => lane.value)).toEqual(["Portál pacienta", "Strukturované dotazníky", "Informované souhlasy"]);
    expect(lanesOf(sampleBoard(), "party").find(lane => lane.value === "IT nemocnice")!.items).toHaveLength(5);
  });
});
