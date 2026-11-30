import { describe, expect, it } from "vitest";
import { candidates, understand } from "./data";

// The prototype's non-AI „Kdo umí…“ is the behaviour the owner reviews (plan § 3.2, § 4.1); it must keep answering a sentence.
describe("Kdo umí… without AI (prototype 5.3)", () => {
  it("finds the topic in an inflected sentence, and an alias", () => {
    expect(understand("kdo ví něco o informovaných souhlasech").topics.map(t => t.id)).toEqual(["consent"]);
    expect(understand("k8s").topics.map(t => t.id)).toEqual(["k8s"]);
    expect(understand("expert na PostgreSQL").minLevel).toBe(4);
  });

  it("ranks by level, confirmations and recency, and lets a named organisation rank its people first", () => {
    const people = candidates("consent").map(c => c.person.id);
    expect(people.slice(0, 2)).toEqual(["kolar", "horak"]);
    expect(candidates("consent", { organization: understand("souhlasy v Orionu").organization })[0]!.person.id).toBe("kralova");
  });

  it("counts a narrower topic as „přes …“", () => {
    const orion = candidates("orion");
    expect(orion.find(c => c.person.id === "horak")!.via?.id).toBe("module");
  });
});
