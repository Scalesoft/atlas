import { describe, expect, it } from "vitest";
import { candidates, clusters, peopleByName, understand } from "./data";

// The prototype's non-AI „Kdo umí…“ is the behaviour the owner reviews (plan § 3.2, § 4.1); it must keep answering a sentence.
describe("Search by knowledge (prototype 5.3)", () => {
  it("finds the topic in an inflected sentence, and an alias", () => {
    expect(understand("kdo ví něco o informovaných souhlasech").topics.map(t => t.id)).toEqual(["consent"]);
    expect(understand("k8s").topics.map(t => t.id)).toEqual(["k8s"]);
    expect(understand("expert na PostgreSQL").minLevel).toBe(4);
  });

  it("ranks by level and recency (no confirmations), and lets a named organisation rank its people first", () => {
    const people = candidates("consent").map(c => c.person.id);
    // A skill in a product counts like any other: Radek Pokorný knows the topic only in Portál ordinace (5, fresh).
    expect(people.slice(0, 3)).toEqual(["kolar", "mala", "pokorny"]);
    // The same level recorded longer ago ranks lower; a topic recorded without a level counts as 2 and is still found.
    expect(people.indexOf("pokorny")).toBeLessThan(people.indexOf("kralova"));
    expect(candidates("consent").find(c => c.person.id === "kucera")?.skill.level).toBeUndefined();
    expect(candidates("consent", { minLevel: 4 }).some(c => c.person.id === "kucera")).toBe(false);
    expect(candidates("consent", { organization: understand("souhlasy v Orionu").organization })[0]!.person.id).toBe("kralova");
  });

  it("counts a narrower topic as „přes …“", () => {
    const orion = candidates("orion");
    expect(orion.find(c => c.person.id === "horak")!.via?.id).toBe("module");
  });

  it("C#: exact people first, then .NET people as related, below an exact expert of the same level; Csharp is C#", () => {
    expect(understand("Csharp").topics.map(t => t.id)).toEqual(["csharp"]);
    const people = candidates("csharp");
    const vlcek = people.findIndex(c => c.person.id === "vlcek");
    expect(people[vlcek]!.related?.topic.id).toBe("dotnet");
    expect(people.findIndex(c => c.person.id === "simek")).toBeLessThan(vlcek);
    // Without the embedding index the hand-made „je součástí“ still leads upward to .NET.
    expect(candidates("csharp", { related: false }).find(c => c.person.id === "vlcek")?.related?.broader).toBe(true);
  });

  it("finds people rated on topics written differently, through embeddings only", () => {
    const related = candidates("consent").filter(c => c.tier === 2).map(c => c.related!.topic.id);
    expect(related).toEqual(expect.arrayContaining(["consent-mgmt", "gdpr-consent", "ethics"]));
    expect(candidates("consent", { related: false }).some(c => c.tier === 2)).toBe(false);
  });

  it("groups topics into category clusters and finds a person by name without a topic", () => {
    const all = clusters();
    expect(all.flatMap(c => c.topics).every(x => x.people > 0)).toBe(true);
    expect(all.find(c => c.category === "domain")!.topics[0]!.topic.id).toBe("consent");
    expect(peopleByName("Horák").map(c => c.person.id)).toEqual(["horak"]);
    expect(peopleByName("Horák")[0]!.topic.id).toBe("module");
  });

  it("treats a topic in a product as its own skill, with overlapping products next", () => {
    const q = understand("informované souhlasy v Portálu pacienta");
    expect([q.topics.map(t => t.id), q.context?.id]).toEqual([["consent"], "portal-pac"]);
    const people = candidates("consent", { context: q.context!.id });
    // Same product first, then the overlapping Portál ordinace (embedding 0.88) and general knowledge by score.
    expect(people.slice(0, 2).map(c => c.person.id)).toEqual(["mala", "vesela"]);
    expect(people.find(c => c.person.id === "pokorny")!.context).toMatchObject({ topic: { id: "portal-ord" }, similarity: 0.88 });
    expect(people.findIndex(c => c.person.id === "pokorny")).toBeLessThan(people.findIndex(c => c.person.id === "stastna"));
  });
});
