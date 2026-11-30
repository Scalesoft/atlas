import { describe, expect, it } from "vitest";
import { addObstacle, block, blockerRecord, blockersByWho, readBlocker, dependentsOf, link, linkCycle, linkNew, obstaclesOf, sampleRequirements, unblock, unlink } from "./data";

describe("prototype 5.3 rules", () => {
  it("writes both directions into the dependent's line and reads them back from either side", () => {
    let items = link(sampleRequirements(), "souhlasy", "portal.ssl", "requires");
    items = link(items, "portal.ssl", "dotazniky.konektor", "blocks");
    expect(items.find(item => item.key === "souhlasy")!.requires).toContain("portal.ssl");
    expect(items.find(item => item.key === "dotazniky.konektor")!.requires).toEqual(["portal.ssl"]);
    expect(dependentsOf(items, "portal.ssl").map(item => item.key)).toEqual(["portal.install", "dotazniky.konektor", "souhlasy"]);
    expect(unlink(items, "souhlasy", "portal.ssl").find(item => item.key === "souhlasy")!.requires).toEqual(["portal.install"]);
  });

  it("a typed name nobody has becomes a new planned requirement of the section, linked in the chosen direction", () => {
    const items = linkNew(sampleRequirements(), "souhlasy", "Právní posudek textů", "requires");
    const created = items.find(item => item.title === "Právní posudek textů")!;
    expect(created).toMatchObject({ key: "pravni-posudek-textu", state: "planned", section: "Informované souhlasy", created: true });
    expect(items.find(item => item.key === "souhlasy")!.requires).toEqual(["portal.install", "pravni-posudek-textu"]);
  });

  it("refuses a link that closes a circle and names it", () => {
    expect(linkCycle(sampleRequirements(), "portal.server", "portal.install", "requires"))
      .toEqual(["Server pro portál", "Instalace portálu", "RDP přístup na server portálu", "Server pro portál"]);
    expect(linkCycle(sampleRequirements(), "portal.install", "souhlasy", "blocks")).toBeNull();
  });

  it("unblocks to the state before, and groups the blocked by who blocks", () => {
    const items = block(sampleRequirements(), "portal.ssl", { reason: "Čeká na objednávku", who: "Jana Nováková", whoContactId: "c-novakova", since: "2026-11-30" });
    expect(blockersByWho(items).map(group => [group.who, group.items.length])).toEqual([["Jana Nováková", 1], ["Petr Dvořák", 1]]);
    expect(unblock(items, "portal.ssl").find(item => item.key === "portal.ssl")).toMatchObject({ state: "in_progress" });
    expect(unblock(items, "portal.ssl").find(item => item.key === "portal.ssl")).not.toHaveProperty("blocker");
  });

  it("keeps the blocker as today's text record and reads it back (R3)", () => {
    const blocker = { who: "Petr Dvořák", whoContactId: "c-dvorak", reason: "Šablony nedodány", since: "2026-11-25" };
    expect(blockerRecord(blocker)).toBe("25. 11. 2026 — Blokováno: Petr Dvořák — Šablony nedodány");
    expect(readBlocker(blockerRecord(blocker), "c-dvorak")).toEqual(blocker);
    expect(readBlocker("25. 11. 2026 — Blokováno: chybí prostup")).toEqual({ who: "", whoContactId: "", reason: "chybí prostup", since: "2026-11-25" });
    expect(readBlocker(blockerRecord({ ...blocker, reason: "" }))).toMatchObject({ who: "Petr Dvořák", reason: "" });
    expect(readBlocker("25. 11. 2026 — Vyzváno: IT nemocnice")).toBeNull();
  });

  it("variant B: the obstacle is a nested requirement the blocked one depends on", () => {
    const items = addObstacle(sampleRequirements(), "souhlasy", "Texty souhlasů schválí právník", "Jana Nováková", "c-novakova");
    const owner = items.find(item => item.key === "souhlasy")!;
    expect(obstaclesOf(items, owner).map(item => [item.key, item.party])).toEqual([["souhlasy.prekazka", "Jana Nováková"]]);
    expect(items.at(-1)!.key).toBe("souhlasy.prekazka");
  });
});
