import { describe, expect, it } from "vitest";
import { addTo, agentMoves, bigAgentMoves, cardsWord, columnsOf, applyMoves, placeOf, lanesOf, moveTo, personMove, progressOf, restore, sampleBoard } from "./data";

describe("prototype 5.3 Kanban rules", () => {
  it("a move changes the state only, keeps the state before „blokováno“ and drops the blocker on the way out", () => {
    const blocked = moveTo(sampleBoard(), "portal.install", "blocked");
    expect(blocked.find(item => item.key === "portal.install")).toMatchObject({ state: "blocked", previousState: "planned" });
    expect(blocked.map(item => item.key)).toEqual(sampleBoard().map(item => item.key));
    const out = moveTo(sampleBoard(), "dotazniky.sablony", "in_progress").find(item => item.key === "dotazniky.sablony")!;
    expect(out.state).toBe("in_progress");
    expect(out.blocker).toBeUndefined();
  });

  it("taking a move back restores that requirement only, someone else's change meanwhile stays", () => {
    const before = sampleBoard(), moved = moveTo(before, "portal.install", "blocked");
    const meanwhile = applyMoves(moved, [personMove]);
    const back = restore(meanwhile, before, "portal.install");
    expect(back.find(item => item.key === "portal.install")).toEqual(before.find(item => item.key === "portal.install"));
    expect(back.find(item => item.key === personMove.key)!.state).toBe(personMove.state);
  });

  it("the three words of „Vlastní…“ most in use are columns after their states, as many as the room holds; the others stay in their state's column", () => {
    const columns = columnsOf(sampleBoard());
    expect(columns.map(column => column.id)).toEqual(["planned", "waiting_for_input", "blocked", "blocked:eskalováno", "in_progress", "in_progress:k ověření", "done", "done:předáno"]);
    expect(placeOf(columns, sampleBoard().find(item => item.key === "dotazniky.konektor")!)).toBe("waiting_for_input");
    expect(columnsOf(sampleBoard(), 1).filter(column => column.word).map(column => column.word)).toEqual(["k ověření"]);
    expect(columnsOf(sampleBoard(), 0)).toHaveLength(5);
    const labelled = moveTo(sampleBoard(), "portal.ssl", "in_progress", "k ověření").find(item => item.key === "portal.ssl")!;
    expect(labelled).toMatchObject({ state: "in_progress", stateLabel: "k ověření" });
    expect(moveTo(sampleBoard(), "dotazniky.pilot", "done").find(item => item.key === "dotazniky.pilot")!.stateLabel).toBeUndefined();
  });

  it("quick add writes a heading at the end of the lane's section, or of the document's last section", () => {
    const bySection = addTo(sampleBoard(), "Kontrola přístupů", "in_progress", "section", "Portál pacienta");
    const at = bySection.findIndex(item => item.title === "Kontrola přístupů");
    expect(bySection[at]).toMatchObject({ section: "Portál pacienta", state: "in_progress" });
    expect(bySection[at + 1]!.section).toBe("Strukturované dotazníky");
    expect(addTo(sampleBoard(), "Závěrečné předání", "planned", "", "").at(-1)).toMatchObject({ section: "Informované souhlasy" });
    expect(addTo(sampleBoard(), "  ", "planned", "", "")).toHaveLength(17);
  });

  it("the AI scene starts from the states it moves away from and lands where the scene says", () => {
    const before = new Map(sampleBoard().map(item => [item.key, item.state]));
    expect(agentMoves.every(move => before.get(move.key) !== move.state) && before.get(personMove.key) !== personMove.state).toBe(true);
    expect(bigAgentMoves.length).toBeGreaterThan(8);
    expect(bigAgentMoves.every(move => before.get(move.key) !== move.state)).toBe(true);
    const after = applyMoves(sampleBoard(), [...agentMoves, personMove]);
    expect(progressOf(after)).toMatchObject({ done: 6, counts: { in_progress: 5 } });
    expect([1, 3, 5, 12].map(cardsWord)).toEqual(["1 karta", "3 karty", "5 karet", "12 karet"]);
  });

  it("counts done of all that apply and groups lanes in the document's order", () => {
    expect(progressOf(sampleBoard())).toMatchObject({ done: 3, all: 16 });
    expect(lanesOf(sampleBoard(), "section").map(lane => lane.value)).toEqual(["Portál pacienta", "Strukturované dotazníky", "Informované souhlasy"]);
    expect(lanesOf(sampleBoard(), "party").find(lane => lane.value === "IT nemocnice")!.items).toHaveLength(5);
  });
});
