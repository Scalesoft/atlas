import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { flushPromises, mount, type VueWrapper } from "@vue/test-utils";
import ContactCard from "./ContactCard.vue";
import { inertBlockHost } from "../../boards/editorBlocks";
import type { ContactData, ContactPatch } from "../../contacts/contactData";
import { drafts, hasUnsavedWork } from "../../lib/unsavedWork";
import { toast } from "vue-sonner";

let wrapper: VueWrapper | undefined;
afterEach(() => { wrapper?.unmount(); wrapper = undefined; document.body.innerHTML = ""; });
/** The card's holder stores a change; what it was asked to write. */
const save = vi.fn<(patch: ContactPatch, base: ContactData) => Promise<unknown>>(async () => {});
const saved = () => save.mock.calls.map(([patch]) => patch);
beforeEach(() => { save.mockReset(); save.mockResolvedValue(undefined); drafts.clear(); });
const jana = { name: "**Jana** Nováková", title: "Ředitelka", emails: ["jana@example.com"], phones: ["+420 777 123 456"] };

it("shows the identifiers as links and nothing to edit when it is not editable", () => {
  wrapper = mount(ContactCard, { attachTo: document.body, props: { contact: jana } });
  expect(wrapper.get('a[href="mailto:jana@example.com"]').text()).toBe("jana@example.com");
  expect(wrapper.get('a[href="tel:+420777123456"]').text()).toBe("+420 777 123 456");
  expect(wrapper.find(".contact-edit-link").exists()).toBe(false);
  expect(wrapper.find('[data-contact-field="address"]').exists()).toBe(false);
});

it("unfolds the card's QR code under it: the plain-text card drawn black on white, no link to the wiki", async () => {
  wrapper = mount(ContactCard, { attachTo: document.body, props: { contact: jana } });
  const toggle = wrapper.get("[data-contact-qr]");
  await toggle.trigger("click");
  await vi.waitFor(() => expect(wrapper!.find("[data-contact-qr-panel] svg").exists()).toBe(true));
  expect(toggle.attributes("aria-expanded")).toBe("true");
  expect(wrapper.get(`#${toggle.attributes("aria-controls")} [role=img]`).attributes("aria-label")).toBeTruthy();
  expect(wrapper.get("[data-contact-qr-panel] svg rect").attributes("fill")).toBe("white");
  expect(wrapper.findAll("[data-contact-qr-panel] svg path")).toHaveLength(9);
});

// A board's card (ContactObjectCard) has no share icons: the vCard and the QR code are the board toolbar's, the code drawn in the card's place.
it("draws its QR code in its own place on a board, over its fields, and asks to be closed from there", async () => {
  wrapper = mount(ContactCard, { attachTo: document.body, props: { contact: jana, fit: true, qr: false } });
  expect(wrapper.find(".contact-share").exists()).toBe(false);
  expect(wrapper.find("[data-contact-qr-panel]").exists()).toBe(false);
  const view = wrapper.get("[data-contact-qrview]");
  expect(view.attributes("inert")).toBeDefined();
  expect(view.find(".contact-qr-svg svg").exists()).toBe(false);
  await wrapper.setProps({ qr: true });
  await vi.waitFor(() => expect(view.find(".contact-qr-svg svg").exists()).toBe(true));
  expect(view.attributes("inert")).toBeUndefined();
  expect(wrapper.classes()).toContain("is-qr");
  expect(view.get("[role=img]").attributes("aria-label")).toBeTruthy();
  await view.get("[data-contact-qr-back]").trigger("click");
  expect(wrapper.emitted("closeQr")).toHaveLength(1);
});

it("edits an identifier in place and emits the change of just that field, validated by the editor's rules", async () => {
  wrapper = mount(ContactCard, { attachTo: document.body, props: { contact: jana, editable: true, save } });
  await wrapper.get('[data-contact-field="emails"] .contact-edit-link').trigger("click");
  const input = wrapper.get("[data-contact-input]");
  await input.setValue("jana@example.com\nj.n@firma.example.test");
  await input.trigger("keydown", { key: "Enter", ctrlKey: true });
  await vi.waitFor(() => expect(saved()).toEqual([{ emails: ["jana@example.com", "j.n@firma.example.test"] }]));
  expect(wrapper.find("[data-contact-input]").exists()).toBe(false);

  await wrapper.get('[data-contact-field="phones"] .contact-edit-link').trigger("click");
  await wrapper.get("[data-contact-input]").setValue("call me");
  await wrapper.get("[data-contact-input]").trigger("blur");
  await vi.waitFor(() => expect(wrapper!.find("[data-contact-error]").exists()).toBe(true));
  expect(saved()).toHaveLength(1);
});

it("Esc leaves a field without a change", async () => {
  wrapper = mount(ContactCard, { attachTo: document.body, props: { contact: jana, editable: true, save } });
  await wrapper.get("[data-contact-reveal]").trigger("click");
  await wrapper.get('[data-contact-field="website"] .contact-edit-link').trigger("click");
  await wrapper.get("[data-contact-input]").setValue("example.test");
  (wrapper.get("[data-contact-input]").element as HTMLElement).focus();
  await wrapper.get("[data-contact-input]").trigger("keydown", { key: "Escape" });
  expect(wrapper.find("[data-contact-input]").exists()).toBe(false);
  expect(save).not.toHaveBeenCalled();
  // The keyboard stays on the field it left, not on the page (keyboard pass).
  await wrapper.vm.$nextTick();
  expect(wrapper.get('[data-contact-field="website"]').element.contains(document.activeElement)).toBe(true);
});

it("leaving a field for another control keeps the focus there", async () => {
  wrapper = mount(ContactCard, { attachTo: document.body, props: { contact: jana, editable: true, save } });
  const other = document.body.appendChild(document.createElement("input"));
  await wrapper.get('[data-contact-field="emails"] .contact-edit-link').trigger("click");
  await wrapper.vm.$nextTick();
  const input = wrapper.get("[data-contact-input]").element as HTMLElement;
  expect(document.activeElement).toBe(input);
  // As a click on the panel's role: at the blur the focus is on <body>, the control it goes to is the blur's relatedTarget.
  input.dispatchEvent(new FocusEvent("blur", { relatedTarget: other }));
  other.focus();
  await vi.waitFor(() => expect(wrapper!.find("[data-contact-input]").exists()).toBe(false));
  await wrapper.vm.$nextTick();
  expect(document.activeElement).toBe(other);
});

it("Esc leaves a Markdown field unchanged, as it leaves an identifier", async () => {
  wrapper = mount(ContactCard, { attachTo: document.body, props: { contact: jana, editable: true, save } });
  await wrapper.get('[data-contact-field="title"]').trigger("click");
  type Editable = HTMLElement & { editor?: import("@tiptap/core").Editor };
  await vi.waitFor(() => expect(document.querySelector<Editable>('[data-contact-field="title"] .ProseMirror')?.editor).toBeDefined());
  await flushPromises();
  const prose = document.querySelector<Editable>('[data-contact-field="title"] .ProseMirror')!;
  prose.editor!.chain().focus("end").insertContent(" a jednatelka").run();
  await flushPromises();
  prose.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", keyCode: 27, bubbles: true, cancelable: true }));
  await flushPromises();
  expect(wrapper.find('[data-contact-field="title"] [data-board-text-editor]').exists()).toBe(false);
  expect(save).not.toHaveBeenCalled();
  // Enter still saves.
  await wrapper.get('[data-contact-field="title"]').trigger("click");
  await vi.waitFor(() => expect(document.querySelector<Editable>('[data-contact-field="title"] .ProseMirror')?.editor).toBeDefined());
  await flushPromises();
  const again = document.querySelector<Editable>('[data-contact-field="title"] .ProseMirror')!;
  again.editor!.chain().focus("end").insertContent(" a jednatelka").run();
  await flushPromises();
  again.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", keyCode: 13, bubbles: true, cancelable: true }));
  await vi.waitFor(() => expect(saved()).toEqual([{ title: "Ředitelka a jednatelka" }]));
});

it("in the editor's panel the first Esc leaves just the field and the next one closes the panel", async () => {
  const [{ Editor }, { default: StarterKit }, { openMarkdownContextPopover }] = await Promise.all([import("@tiptap/core"), import("@tiptap/starter-kit"), import("@atlas/markdown/core")]);
  const editor = new Editor({ element: document.body.appendChild(document.createElement("div")), extensions: [StarterKit] });
  const anchor = document.body.appendChild(document.createElement("button"));
  openMarkdownContextPopover({ editor, anchor, title: "Kontakt", trackSelection: false, render: panel => { wrapper = mount(ContactCard, { attachTo: panel.appendChild(document.createElement("div")), props: { contact: jana, editable: true, save } }); } });
  const panel = () => document.querySelector(".md-context-popover");
  await wrapper!.get('[data-contact-field="phones"] .contact-edit-link').trigger("click");
  const input = wrapper!.get("[data-contact-input]").element as HTMLElement;
  input.focus();
  input.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true, cancelable: true }));
  await wrapper!.vm.$nextTick();
  expect(wrapper!.find("[data-contact-input]").exists()).toBe(false);
  expect(panel()).not.toBeNull();
  await wrapper!.vm.$nextTick();
  document.activeElement!.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true, cancelable: true }));
  expect(panel()).toBeNull();
  expect(save).not.toHaveBeenCalled();
  editor.destroy();
});

// UX1-5 (F3): six empty „+ Funkce …“ on every row of the directory; they wait until the card is being edited.
it("keeps the empty fields out of sight until the keyboard comes into the card, and hides them again when it leaves", async () => {
  wrapper = mount(ContactCard, { attachTo: document.body, props: { contact: jana, editable: true, save } });
  const visibleEmpty = () => wrapper!.findAll(".contact-field.is-empty").filter(field => field.attributes("hidden") === undefined).map(field => field.attributes("data-contact-field"));
  expect(visibleEmpty()).toEqual([]);
  expect(wrapper.find(".contact-placeholder").exists()).toBe(false);
  expect(wrapper.find('[data-contact-field="address"]').exists()).toBe(false);
  expect(wrapper.find("[data-contact-reveal]").exists()).toBe(true);

  // Tab onto the name: the card opens and Tab goes on into the empty fields.
  (wrapper.get('[data-contact-field="name"]').element as HTMLElement).focus();
  await wrapper.vm.$nextTick();
  expect(visibleEmpty()).toEqual(["organization", "department", "website", "aliases", "address"]);
  expect(wrapper.find("[data-contact-reveal]").exists()).toBe(false);
  expect(wrapper.get('[data-contact-field="organization"]').attributes("tabindex")).toBe("0");

  (document.activeElement as HTMLElement).blur();
  await vi.waitFor(() => expect(visibleEmpty()).toEqual([]));
});

it("Doplnit opens the card at its first empty field, and a read-only or compact card never offers it", async () => {
  wrapper = mount(ContactCard, { attachTo: document.body, props: { contact: jana, editable: true, save } });
  await wrapper.get("[data-contact-reveal]").trigger("click");
  await vi.waitFor(() => expect(document.activeElement).toBe(wrapper!.get('[data-contact-field="organization"]').element));
  await new Promise(resolve => setTimeout(resolve));
  expect(wrapper.find('[data-contact-field="address"]').exists()).toBe(true);
  wrapper.unmount();

  wrapper = mount(ContactCard, { attachTo: document.body, props: { contact: jana, editable: true, save, compact: true } });
  expect(wrapper.find("[data-contact-reveal]").exists()).toBe(false);
  wrapper.unmount();
  wrapper = mount(ContactCard, { attachTo: document.body, props: { contact: { ...jana, organization: "A", department: "B", website: "https://a.cz", address: "C", aliases: ["JN"] }, editable: true, save } });
  expect(wrapper.find("[data-contact-reveal]").exists()).toBe(false);
});

it("shows the aliases people search by and edits them in place, one per line, each once; none left clears them", async () => {
  wrapper = mount(ContactCard, { attachTo: document.body, props: { contact: { ...jana, aliases: ["JN", "Janička"] }, editable: true, save } });
  expect([...wrapper.findAll(".contact-alias")].map(alias => alias.text())).toEqual(["JN", "Janička"]);
  await wrapper.get('[data-contact-field="aliases"] .contact-edit-link').trigger("click");
  const input = wrapper.get("[data-contact-input]");
  await input.setValue("JN\n  Janicka \njn\nJNo");
  await input.trigger("keydown", { key: "Enter", ctrlKey: true });
  await vi.waitFor(() => expect(saved()).toEqual([{ aliases: ["JN", "Janicka", "JNo"] }]));
  await wrapper.get('[data-contact-field="aliases"] .contact-edit-link').trigger("click");
  await wrapper.get("[data-contact-input]").setValue("");
  await wrapper.get("[data-contact-input]").trigger("blur");
  await vi.waitFor(() => expect(saved()).toHaveLength(2));
  expect(saved()[1]).toEqual({ aliases: null });
  await wrapper.get('[data-contact-field="aliases"] .contact-edit-link').trigger("click");
  await wrapper.get("[data-contact-input]").setValue("x".repeat(61));
  await wrapper.get("[data-contact-input]").trigger("blur");
  await vi.waitFor(() => expect(wrapper!.get("[data-contact-error]").text()).toContain("60 znaků"));
});

// Owner guard: a contact's own field is that contact's text; typing a name there never searches people nor makes a mention.
it("types a known name into its own name field as plain text, without any people search", async () => {
  const search = vi.fn(async () => [{ name: "Jana Nováková", objectId: "0b5f3c1e-2d4a-4e8b-9f7a-1c2d3e4f5a6b" }]);
  wrapper = mount(ContactCard, { attachTo: document.body, props: { contact: { name: "Nový" }, editable: true, save, host: { ...inertBlockHost, contacts: { search, get: async () => null } } } });
  await wrapper.get('[data-contact-field="name"]').trigger("click");
  type Editable = HTMLElement & { editor?: import("@tiptap/core").Editor };
  const prose = await vi.waitFor(() => { const element = document.querySelector<Editable>('[data-contact-field="name"] .ProseMirror'); expect(element?.editor).toBeDefined(); return element! });
  for (const char of " @Jana Nováková ") prose.editor!.view.dispatch(prose.editor!.state.tr.insertText(char));
  await new Promise(resolve => setTimeout(resolve, 300));
  expect(search).not.toHaveBeenCalled();
  expect(prose.querySelector(".md-contact-inline")).toBeNull();
  expect(document.querySelector("[data-testid=contact-suggestions]")).toBeNull();
  expect(prose.editor!.getText()).toContain("@Jana Nováková");
});

it("shows the logo or photo over the initials and uploads or removes it where the holder can upload (package G)", async () => {
  const photo = "/api/contacts/00000000-0000-4000-8000-000000000001/photo?v=0123456789abcdef";
  wrapper = mount(ContactCard, { attachTo: document.body, props: { contact: { ...jana, photo } } });
  const image = wrapper.get("[data-contact-photo]");
  expect([image.attributes("src"), image.attributes("loading"), wrapper.get(".contact-avatar").text()]).toEqual([photo, "lazy", "JN"]);
  await image.trigger("error");
  expect(wrapper.find("[data-contact-photo]").exists()).toBe(false);
  wrapper.unmount();

  const upload = vi.fn(async () => photo);
  wrapper = mount(ContactCard, { attachTo: document.body, props: { contact: jana, editable: true, save, upload } });
  await wrapper.get("[data-contact-reveal]").trigger("click");
  const chooser = vi.spyOn(HTMLInputElement.prototype, "click").mockImplementation(function (this: HTMLInputElement) {
    Object.defineProperty(this, "files", { value: [new File(["png"], "logo.png", { type: "image/png" })] });
    this.onchange?.(new Event("change"));
  });
  await wrapper.get("[data-contact-photo-upload]").trigger("click");
  await vi.waitFor(() => expect(saved()).toEqual([{ photo }]));
  chooser.mockRestore();
  await wrapper.setProps({ contact: { ...jana, photo } });
  await wrapper.get("[data-contact-photo-remove]").trigger("click");
  expect(saved()[1]).toEqual({ photo: null });

  // A holder that cannot upload (the overview, a read-only detail) offers nothing.
  wrapper.unmount();
  wrapper = mount(ContactCard, { attachTo: document.body, props: { contact: jana, editable: true, save } });
  await wrapper.get("[data-contact-reveal]").trigger("click");
  expect(wrapper.find("[data-contact-photo-upload]").exists()).toBe(false);
});

it("opens a field that says it is a button with Space, without scrolling the page (review 3.5.1, finding 13)", async () => {
  wrapper = mount(ContactCard, { attachTo: document.body, props: { contact: jana, editable: true, save } });
  const name = wrapper.get('[data-contact-field="name"]');
  expect(name.attributes("role")).toBe("button");
  const event = new KeyboardEvent("keydown", { key: " ", bubbles: true, cancelable: true });
  name.element.dispatchEvent(event);
  await wrapper.vm.$nextTick();
  expect(event.defaultPrevented).toBe(true);
  expect(name.classes()).toContain("is-editing");
});

it("draws an internal person (a contact linked to an account) on that user's colour, as the editor's card does; anyone else on the accent", async () => {
  const { themedUserColor } = await import("../../live/collaboratorColors");
  wrapper = mount(ContactCard, { attachTo: document.body, props: { contact: { ...jana, directoryId: "u1" } } });
  const avatar = wrapper.get<HTMLElement>(".contact-avatar");
  expect(avatar.attributes("data-contact-internal")).toBeDefined();
  const probe = document.createElement("span");
  probe.style.background = themedUserColor("u1");
  expect(avatar.element.style.background).toBe(probe.style.background);
  expect(avatar.element.style.background).not.toBe("");
  await wrapper.setProps({ contact: jana });
  expect([avatar.attributes("data-contact-internal"), avatar.element.style.background]).toEqual([undefined, ""]);
});

const field = (name: string) => wrapper!.get(`[data-contact-field="${name}"]`);
const input = () => wrapper!.get<HTMLTextAreaElement>("[data-contact-input]");

it("hands over the list as it was when the field was opened, so the holder keeps what a colleague added meanwhile (BOARD-8)", async () => {
  wrapper = mount(ContactCard, { attachTo: document.body, props: { contact: jana, editable: true, save, id: "c1" } });
  await field("emails").get(".contact-edit-link").trigger("click");
  const theirs = { ...jana, emails: ["jana@example.com", "kolega@example.test"] };
  await wrapper.setProps({ contact: theirs });
  await input().setValue("jana@example.com\nmoje@example.test");
  await input().trigger("keydown", { key: "Enter", ctrlKey: true });
  await vi.waitFor(() => expect(save.mock.calls).toEqual([[{ emails: ["jana@example.com", "moje@example.test"] }, jana]]));
  // Opened and left as it was: a colleague's change of it meanwhile is not taken back.
  await field("emails").get(".contact-edit-link").trigger("click");
  await wrapper.setProps({ contact: { ...theirs, emails: ["nova@example.test"] } });
  await input().trigger("keydown", { key: "Enter", ctrlKey: true });
  await flushPromises();
  expect(save).toHaveBeenCalledTimes(1);
});

it("says what a colleague had saved in the website this edit replaced (BOARD-8)", async () => {
  wrapper = mount(ContactCard, { attachTo: document.body, props: { contact: { ...jana, website: "https://a.example.test" }, editable: true, save, id: "c1" } });
  await field("website").get(".contact-edit-link").trigger("click");
  await wrapper.setProps({ contact: { ...jana, website: "https://kolega.example.test" } });
  await input().setValue("https://moje.example.test");
  await input().trigger("keydown", { key: "Enter" });
  await vi.waitFor(() => expect(wrapper!.get("[data-contact-error]").text()).toContain("https://kolega.example.test"));
});

it("keeps a field whose save was refused open with the typed text and says why; the next save sends it (BOARD-9)", async () => {
  wrapper = mount(ContactCard, { attachTo: document.body, props: { contact: jana, editable: true, save, id: "c1" } });
  save.mockRejectedValueOnce(new Error("Spojení se nepodařilo."));
  await field("emails").get(".contact-edit-link").trigger("click");
  await input().setValue("jana@example.com\noffline@example.test");
  await input().trigger("keydown", { key: "Enter", ctrlKey: true });
  await vi.waitFor(() => expect(wrapper!.get("[data-contact-unsaved]").text()).toContain("Spojení se nepodařilo."));
  expect(input().element.value).toBe("jana@example.com\noffline@example.test");
  // The tab asks before it closes.
  expect(hasUnsavedWork()).toBe(true);
  // A colleague's address that came meanwhile stays: the retry is still an edit of the list as first opened.
  await wrapper.setProps({ contact: { ...jana, emails: ["jana@example.com", "kolega@example.test"] } });
  await input().trigger("keydown", { key: "Enter", ctrlKey: true });
  await vi.waitFor(() => expect(wrapper!.find("[data-contact-unsaved]").exists()).toBe(false));
  expect(save.mock.calls[1]).toEqual([{ emails: ["jana@example.com", "offline@example.test"] }, jana]);
  expect(wrapper.find("[data-contact-input]").exists()).toBe(false);
  expect(hasUnsavedWork()).toBe(false);
});

it("an address the rules refuse stays in its open field too, and Esc gives it up (BOARD-9)", async () => {
  wrapper = mount(ContactCard, { attachTo: document.body, props: { contact: jana, editable: true, save, id: "c1" } });
  await field("phones").get(".contact-edit-link").trigger("click");
  await input().setValue("zavolej mi");
  await input().trigger("keydown", { key: "Enter", ctrlKey: true });
  await vi.waitFor(() => expect(wrapper!.find("[data-contact-unsaved]").exists()).toBe(true));
  expect(input().element.value).toBe("zavolej mi");
  await input().trigger("keydown", { key: "Escape" });
  expect(wrapper.find("[data-contact-unsaved]").exists()).toBe(false);
  await field("phones").get(".contact-edit-link").trigger("click");
  expect(input().element.value).toBe("+420 777 123 456");
});

it("a save refused after its card went is said in a toast, and the text waits in the next card of the contact (BOARD-9)", async () => {
  const failed = vi.spyOn(toast, "error").mockReturnValue("");
  let refuse!: (error: Error) => void;
  save.mockReturnValueOnce(new Promise((_, reject) => { refuse = reject; }));
  wrapper = mount(ContactCard, { attachTo: document.body, props: { contact: jana, editable: true, save, id: "c1" } });
  await field("emails").get(".contact-edit-link").trigger("click");
  await input().setValue("offline@example.test");
  await input().trigger("keydown", { key: "Enter", ctrlKey: true });
  await vi.waitFor(() => expect(save).toHaveBeenCalled());
  wrapper.unmount();
  refuse(new Error("Spojení se nepodařilo."));
  await flushPromises();
  expect(failed).toHaveBeenCalledWith(expect.stringContaining("Spojení se nepodařilo."), expect.anything());
  // Another contact's card and one that only reads open nothing.
  wrapper = mount(ContactCard, { attachTo: document.body, props: { contact: jana, editable: true, save, id: "c2" } });
  expect(wrapper.find("[data-contact-input]").exists()).toBe(false);
  wrapper.unmount();
  wrapper = mount(ContactCard, { attachTo: document.body, props: { contact: jana, id: "c1" } });
  expect(wrapper.find("[data-contact-input]").exists()).toBe(false);
  await wrapper.setProps({ editable: true, save });
  expect(input().element.value).toBe("offline@example.test");
  failed.mockRestore();
});

it("a Markdown field whose save was refused opens again with the typed text (BOARD-9)", async () => {
  type Editable = HTMLElement & { editor?: import("@tiptap/core").Editor };
  const prose = () => vi.waitFor(() => { const element = document.querySelector<Editable>('[data-contact-field="title"] .ProseMirror'); expect(element?.editor).toBeDefined(); return element!; });
  wrapper = mount(ContactCard, { attachTo: document.body, props: { contact: jana, editable: true, save, id: "c1" } });
  save.mockRejectedValueOnce(new Error("Spojení se nepodařilo."));
  await field("title").trigger("click");
  const first = await prose();
  await flushPromises();
  first.editor!.chain().focus("end").insertContent(" a jednatelka").run();
  await flushPromises();
  first.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", keyCode: 13, bubbles: true, cancelable: true }));
  await vi.waitFor(() => expect(wrapper!.find("[data-contact-unsaved]").exists()).toBe(true));
  const again = await prose();
  await vi.waitFor(() => expect(again.editor!.getText()).toBe("Ředitelka a jednatelka"));
  await flushPromises();
  again.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", keyCode: 13, bubbles: true, cancelable: true }));
  await vi.waitFor(() => expect(saved()).toEqual([{ title: "Ředitelka a jednatelka" }, { title: "Ředitelka a jednatelka" }]));
  await vi.waitFor(() => expect(wrapper!.find("[data-contact-unsaved]").exists()).toBe(false));
});

it("does not open its empty fields under a pressed pencil: only the keyboard's focus does (BOARD-13)", async () => {
  wrapper = mount(ContactCard, { attachTo: document.body, props: { contact: jana, editable: true, save, id: "c1" } });
  const pencil = field("emails").get<HTMLElement>(".contact-edit-link");
  // As a mouse press: the focus comes without :focus-visible.
  const matches = vi.spyOn(pencil.element, "matches").mockImplementation(selector => selector !== ":focus-visible");
  pencil.element.focus();
  await wrapper.vm.$nextTick();
  expect(wrapper.find("[data-contact-reveal]").exists()).toBe(true);
  matches.mockRestore();
  await pencil.trigger("click");
  expect(wrapper.find("[data-contact-input]").exists()).toBe(true);
});

it("a pencil pressed while another field is open keeps its place, then saves that field and opens its own (BOARD-13)", async () => {
  wrapper = mount(ContactCard, { attachTo: document.body, props: { contact: jana, editable: true, save, id: "c1" } });
  await field("emails").get(".contact-edit-link").trigger("click");
  await input().setValue("nova@example.test");
  const pencil = field("phones").get(".contact-edit-link");
  const press = new MouseEvent("mousedown", { bubbles: true, cancelable: true });
  pencil.element.dispatchEvent(press);
  // The open field is not left (and does not fold) under the press.
  expect(press.defaultPrevented).toBe(true);
  save.mockRejectedValueOnce(new Error("Spojení se nepodařilo."));
  await pencil.trigger("click");
  await vi.waitFor(() => expect(saved()).toEqual([{ emails: ["nova@example.test"] }]));
  // The refused e-mail is said and waits; the field being typed in now stays open.
  await vi.waitFor(() => expect(wrapper!.get("[data-contact-unsaved]").text()).toContain("E-maily"));
  await flushPromises();
  expect(field("phones").find("[data-contact-input]").exists()).toBe(true);
  expect(saved()).toHaveLength(1);
});
