/**
 * „Upravit znalosti“ asked outside the shell (a person's card in a page, the page contact editor): a window event the shell answers with the
 * person dock and its editor (App.vue), as the editor asks for its shortcut help. Contact code then has no import path of its own to the dock,
 * whose code stays out of the first load (the bundle budget).
 */
export const EDIT_KNOWLEDGE_EVENT = "atlas:edit-knowledge";
/** „Otevřít osobu“ of a person's card in a page: the same dock without the editor, the page staying where it is. */
export const OPEN_PERSON_EVENT = "atlas:open-person";

export const editKnowledge = (contactId: string) => { window.dispatchEvent(new CustomEvent<string>(EDIT_KNOWLEDGE_EVENT, { detail: contactId })); };
export const openPersonDock = (contactId: string) => { window.dispatchEvent(new CustomEvent<string>(OPEN_PERSON_EVENT, { detail: contactId })); };
