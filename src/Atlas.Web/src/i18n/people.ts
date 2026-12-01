import { translate } from ".";

/** The person page (`#/people/<contact>/<section>`, people model 5.3.2) and the sections it shares with the profile. The Czech source. */
const cs = {
  page: {
    eyebrow: "Osoba",
    navLabel: "Oddíly osoby",
    loading: "Načítání osoby…",
    missingTitle: "Osoba není k dispozici",
    missingText: "Kontakt neexistuje, je v koši, nebo k němu nemáte přístup.",
    failedTitle: "Osobu se nepodařilo načíst",
    external: "Externí kontakt",
    unknownTitle: "Tento oddíl tu není",
    unknownText: "Oddíl neexistuje nebo ho nemůžete vidět.",
    unknownAction: "Přehled",
    accountMissingTitle: "Účet tu nelze spravovat",
    accountMissingText: "Účet není v seznamu Lidé, například autor obnoveného obsahu.",
  },
  groups: { person: "Osoba", access: "Přístup", account: "Účet", own: "Jen pro vás" },
  sections: {
    overview: "Přehled",
    knowledge: "Znalosti",
    activity: "Aktivita",
    mentions: "Výskyty",
    access: "Přístupy",
    groups: "Skupiny",
    tokens: "Tokeny",
    account: "Účet",
    audit: "Záznam změn",
  },
  descriptions: {
    overview: "Kdo to je a jak ho zastihnete.",
    knowledge: "Co umí: témata, úroveň a kdo ji odhadl.",
    activity: "Změny stránek a tabulí, které smíte číst.",
    mentions: "Kde se o osobě píše: stránky, tabule, vazby a diskuse.",
    spaceAccess: "Přístup osoby do prostorů, které spravujete. Mění se v nastavení prostoru.",
    ownAudit: "Kdo a kdy měnil vaše přístupy a účet.",
  },
  mentions: { usage: "Použito na", relations: "Vazby", discussion: "Diskuse" },
  spaceAccess: { open: (space: string) => `Přístup v prostoru ${space}`, none: "Nespravujete žádný prostor." },
};
export type PeopleMessages = typeof cs;

export default translate(cs, { en: () => import("./people.en") });
