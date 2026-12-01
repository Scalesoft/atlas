<script setup lang="ts">
import { ref } from "vue";
import type { DirectoryUser } from "../../administration";
import type { Space } from "../../api";
import { createLiveObjects } from "../../objects/liveObjects";
import type { ObjectDto } from "../../objects/objectApi";
import PersonPage from "../people/PersonPage.vue";
import OptionPills from "../settings/OptionPills.vue";
import SettingsSection from "../settings/SettingsSection.vue";
import { provideSettingsContext, type SettingsContext } from "../settings/context";
import { createSettingsFlash, provideSettingsFlash } from "../settings/flash";
import { provideSettingsRoute } from "../settings/useSettingsRoute";

/**
 * The person page (people/PersonPage.vue, `#/people/<contact>/<section>`) as each reader sees it: one page, the role only adds
 * sections. Sample data, no backend: the contact comes from a gallery store, the account from a fixed directory row; the sections
 * that read the server (Znalosti, Aktivita, Výskyty, the account parts) show their own loading or error states here.
 */
const router = provideSettingsRoute("#/gallery/people-page");
provideSettingsFlash(createSettingsFlash(router));
const now = "2026-11-30T09:00:00Z";
const dto = (id: string, data: Record<string, unknown>): ObjectDto => ({ id, typeId: "atlas.contact", scope: "wiki", spaceId: null, title: String(data.name), version: 1, updatedAt: now,
  data, ownerId: null, createdAt: now, createdBy: null, editingModel: "fields", canEdit: true });
const contacts: Record<string, ObjectDto> = {
  "c-jana": dto("c-jana", { name: "Jana Nováková", title: "Vedoucí provozu", organization: "Example s.r.o.", emails: ["jana.novakova@example.test"], phones: ["+420 600 000 001"], directoryId: "u-jana" }),
  "c-ota": dto("c-ota", { name: "Ota Dodavatel", title: "Konzultant", organization: "Dodavatel a.s.", emails: ["ota@dodavatel.example.test"] }),
};
const store = createLiveObjects({ get: async (id) => contacts[id]!, change: async () => ({ version: 2, duplicate: false }) });
const jana: DirectoryUser = { id: "u-jana", username: "jana.novakova", displayName: "Jana Nováková", isActive: true, isWikiAdmin: false, version: "v1", hasBuiltinCredential: true, source: "builtin", credentialState: "active" };
const ops = { id: "ops", name: "Provoz", icon: "workflow", color: "green", role: "Admin", pinPolicy: "None", pinned: false, pageCount: 46, lastChangedAt: null } as Space;

type Role = "colleague" | "space" | "admin" | "external";
const role = ref<Role>("colleague");
const roles = [
  { value: "colleague", label: "Kolega" },
  { value: "space", label: "Správce prostoru" },
  { value: "admin", label: "Správce wiki" },
  { value: "external", label: "Externí kontakt" },
];
const context: SettingsContext = {
  userId: "u-reader",
  get isWikiAdmin() { return role.value === "admin"; },
  get spaces() { return role.value === "space" ? [ops] : []; },
  backupWarning: null,
  version: undefined,
  imported: () => {}, warning: () => {}, openPage: () => {}, newTemplate: () => {}, newPage: () => {}, spaceChanged: () => {}, spaceTrashed: () => {}, spacesChanged: () => {}, accessChanged: () => {},
};
provideSettingsContext(context);
</script>

<template>
  <SettingsSection title="PersonPage: jedna stránka pro všechny role" description="Všechno o člověku v oddílech plochy nastavení (SettingsShell). Kolega vidí Osobu (Přehled, Znalosti, Aktivita, Výskyty), správce prostoru navíc Přístupy jako odkazy na člověka v každém prostoru, který spravuje, správce wiki oddíly bývalé karty účtu (Přístupy, Skupiny, Tokeny, Účet, Záznam změn). Externí kontakt (bez účtu) má jen Přehled, Znalosti a Výskyty. Oddíl, který role nevidí, v navigaci není. Vlastní osoba je Profil (ProfilePage) se stejnými skupinami. Proti doku osoby: dok je rychlý pohled vedle obsahu odkudkoli, stránka je cíl, kam dok vede tlačítkem „Otevřít profil“.">
    <OptionPills v-model="role" :options="roles" label="Kdo se dívá" />
    <PersonPage :key="role" :contact-id="role === 'external' ? 'c-ota' : 'c-jana'" :store="store" :account-of="async () => jana" data-example-person-page />
  </SettingsSection>
</template>
