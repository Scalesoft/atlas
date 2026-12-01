/**
 * „Upravit znalosti“ asked outside the shell (a person's card in a page, the page contact editor): a window event the shell answers with the
 * person dock and its editor (App.vue), as the editor asks for its shortcut help. Contact code then has no import path of its own to the dock,
 * whose code stays out of the first load (the bundle budget).
 */
export const EDIT_KNOWLEDGE_EVENT = "atlas:edit-knowledge";
/**
 * „Otevřít osobu“ of a person's card in a page, and every name that opens the dock (PersonLink): the same dock without the editor, the
 * page staying where it is. The detail is a contact id or `{ accountId }`. A link reaching the dock's code itself put that code into the
 * graph of the print entry too, and the shared modules of the first load split into more chunks (+8 KiB gzip, the bundle budget).
 */
export const OPEN_PERSON_EVENT = "atlas:open-person";
export type OpenPersonDetail = string | { accountId: string };

export const editKnowledge = (contactId: string) => { window.dispatchEvent(new CustomEvent<string>(EDIT_KNOWLEDGE_EVENT, { detail: contactId })); };
export const openPersonDock = (person: OpenPersonDetail) => { window.dispatchEvent(new CustomEvent<OpenPersonDetail>(OPEN_PERSON_EVENT, { detail: person })); };
