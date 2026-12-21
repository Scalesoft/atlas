import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { computed, defineComponent, h, onMounted, ref } from 'vue';
import { flushPromises, mount } from '@vue/test-utils';
import type { MarkdownEditorState } from '@atlas/markdown/core';
import DocumentEditor from './DocumentEditor.vue';
import { emptyDocument } from '../document';
import { joinPageCollaboration } from '../collaboration';
import { forgetUnsentText, setUnsentAccount, unsentTextLeft, unsentTexts } from '../editor/unsentText';

const doc = (...texts: string[]) => ({ type: 'doc', content: texts.map(text => ({ type: 'paragraph', content: [{ type: 'text', text }] })) });
type Doc = ReturnType<typeof doc>;
// Each shared session: the document its editor starts from, its editor (setContent recorded) and a way to publish its state.
const sessions = vi.hoisted(() => ({ unreadable: false,
  starts: [] as Doc[],
  live: [] as { editor: { state: { doc: { toJSON(): Doc }; selection: unknown }; isDestroyed: boolean; isEditable: boolean; view: { hasFocus(): boolean };
    commands: { setContent: ReturnType<typeof vi.fn> }; selected: ReturnType<typeof vi.fn>; focus: ReturnType<typeof vi.fn> };
    publish(patch: Partial<MarkdownEditorState>): void; type(next: Doc): void }[],
}));
vi.mock('../editor/unsentEdits', async original => ({ ...(await original<typeof import('../editor/unsentEdits')>()),
  keepCaret: vi.fn(() => 'kept caret'), caretIn: vi.fn(() => 'caret in the new document') }));
vi.mock('../collaboration', async original => ({
  ...(await original<typeof import('../collaboration')>()),
  joinPageCollaboration: vi.fn(async () => ({ lease: { generation: 'g', currentVersion: 1 }, adapter: {} })),
}));
vi.mock('@atlas/markdown/vue', () => ({
  MarkdownSourcePanel: defineComponent({ render: () => null }),
  MarkdownDraftConfirmation: defineComponent({ render: () => null }),
  useMarkdownSourceDraft: () => ({ dirty: computed(() => false), busy: ref(false), apply: async () => true, discard() {}, close() {} }),
  MarkdownEditor: defineComponent({
    name: 'StubEditor', props: ['modelValue', 'collaboration', 'readonly'], emits: ['created'],
    setup(props, { expose, emit }) {
      const shared = !!props.collaboration;
      let current = shared ? sessions.starts.shift()! : undefined;
      // A ProseMirror document is immutable: typing makes a new one.
      const node = (value?: Doc) => ({ toJSON: () => value!, content: { size: 0 }, textBetween: (_from: number, _to: number, separator: string) => value!.content.map(block => block.content[0]!.text).join(separator) });
      const editor = { state: { doc: node(current), selection: { anchor: 2, head: 2 } }, isDestroyed: false, isEditable: true,
        view: { hasFocus: () => true }, commands: { setContent: vi.fn() }, selected: vi.fn(), focus: vi.fn(),
        chain() {
          const chain = { command: (run: (props: { tr: unknown }) => boolean) => { run({ tr: { doc: editor.state.doc, setSelection: editor.selected } }); return chain; },
            focus: (...args: unknown[]) => { editor.focus(...args); return chain; }, run: () => true };
          return chain;
        } };
      let state = { lifecycle: 'ready', binding: shared ? 'collaborative' : 'local', connection: shared ? 'online' : 'local', error: null,
        editable: shared, pendingChanges: 0 } as unknown as MarkdownEditorState;
      const listeners = new Set<(state: MarkdownEditorState) => void>();
      const controller = { get state() { return state; }, query: () => ({ enabled: false }), getValue: () => { if (!shared) return props.modelValue; if (sessions.unreadable) throw new Error('unreadable'); return { ...emptyDocument(), document: current, plugins: [{ id: 'atlas-requirements', version: 4 }] }; },
        subscribe: (listener: (state: MarkdownEditorState) => void) => { listeners.add(listener); return () => listeners.delete(listener); } };
      expose({ controller });
      if (shared) sessions.live.push({ editor,
        publish(patch) { state = { ...state, ...patch }; for (const listener of [...listeners]) listener(state); },
        type(next) { current = next; editor.state.doc = node(next); } });
      onMounted(() => emit('created', controller));
      return () => h('div', shared ? { class: 'ProseMirror', ref: (element: unknown) => { if (element) (element as { editor?: unknown }).editor = editor; } } : {});
    },
  }),
}));
beforeEach(() => setUnsentAccount('u'));
afterEach(() => { vi.clearAllMocks(); sessions.live.length = 0; sessions.starts.length = 0; forgetUnsentText(); });
const mountWriter = () => mount(DocumentEditor, { attachTo: document.body, props: { value: emptyDocument(), readonly: false, dark: false, accent: 'blue', spaceId: 's', pageId: 'p',
  documentTitle: 'Page', identity: { id: 'u', displayName: 'Test' }, collaborationAllowed: true } });
const copies = () => unsentTexts.value.map(text => text.markdown().trim());

// A replace ends the session on the writer's next write (SUPERSEDED), or at once: the server revalidates the older generation's peers
// (FORBIDDEN, CollaborationGenerationFence). Either way the writer joins the new generation and what it typed goes along.
it.each([
  '[SUPERSEDED] The document was replaced; join it again.',
  '[FORBIDDEN] Access to the document has been revoked. Local changes remain in this session.',
])('joins a replaced session again by itself and puts back what was typed but never sent (%s)', async message => {
  // The first session holds A B; the page then starts again from a revision whose B an agent rewrote.
  sessions.starts.push(doc('A', 'B'), doc('A', 'B by AI'));
  const wrapper = mount(DocumentEditor, { props: { value: emptyDocument(), readonly: false, dark: false, accent: 'blue', spaceId: 's', pageId: 'p',
    identity: { id: 'u', displayName: 'Test' }, collaborationAllowed: true } });
  try {
    await flushPromises();
    const first = sessions.live[0]!;
    first.type(doc('A typed', 'B'));
    first.publish({ pendingChanges: 1 });
    first.publish({ lifecycle: 'failed', connection: 'failed', editable: false, error: { kind: 'collaboration', message, recoverable: false } });
    await flushPromises();
    // No refusal and no „Připojit znovu“: the session that was online opens the new generation quietly, and the host is told.
    expect(wrapper.find('[role=alert]').exists()).toBe(false);
    expect(wrapper.emitted('reopened')).toHaveLength(1);
    expect(sessions.live[1]!.editor.commands.setContent).toHaveBeenCalledExactlyOnceWith(doc('A typed', 'B by AI'), { emitUpdate: true });
  } finally { wrapper.unmount(); }
});

it('shows the refusal when the session that ended cannot be joined again', async () => {
  sessions.starts.push(doc('A'));
  const { joinPageCollaboration } = await import('../collaboration');
  const wrapper = mount(DocumentEditor, { props: { value: emptyDocument(), readonly: false, dark: false, accent: 'blue', spaceId: 's', pageId: 'p',
    identity: { id: 'u', displayName: 'Test' }, collaborationAllowed: true } });
  try {
    await flushPromises();
    vi.mocked(joinPageCollaboration).mockRejectedValueOnce(new Error('Stránka není dostupná.'));
    sessions.live[0]!.publish({ lifecycle: 'failed', connection: 'failed', editable: false,
      error: { kind: 'collaboration', message: '[FORBIDDEN] Access to the document has been revoked.', recoverable: false } });
    await flushPromises();
    expect(wrapper.get('[role=alert]').text()).toContain('Přístup ke stránce byl odebrán');
    expect(wrapper.emitted('reopened')).toBeUndefined();
  } finally { wrapper.unmount(); }
});

it('puts the caret of the writer back into the editor of the new session, which mounts in place of the old one', async () => {
  sessions.starts.push(doc('A', 'B'), doc('A', 'B by AI'));
  const { keepCaret, caretIn } = await import('../editor/unsentEdits');
  const wrapper = mount(DocumentEditor, { props: { value: emptyDocument(), readonly: false, dark: false, accent: 'blue', spaceId: 's', pageId: 'p',
    identity: { id: 'u', displayName: 'Test' }, collaborationAllowed: true } });
  try {
    await flushPromises();
    const first = sessions.live[0]!;
    first.type(doc('A typed', 'B'));
    first.publish({ pendingChanges: 1 });
    first.publish({ lifecycle: 'failed', connection: 'failed', editable: false,
      error: { kind: 'collaboration', message: '[FORBIDDEN] Access to the document has been revoked.', recoverable: false } });
    await flushPromises();
    expect(keepCaret).toHaveBeenCalledExactlyOnceWith(first.editor.state.doc, first.editor.state.selection);
    const second = sessions.live[1]!;
    // Into the document with the typed text put back, then focused where the writer was, without scrolling the page.
    expect(caretIn).toHaveBeenCalledExactlyOnceWith('kept caret', second.editor.state.doc);
    expect(second.editor.commands.setContent.mock.invocationCallOrder[0]).toBeLessThan(vi.mocked(caretIn).mock.invocationCallOrder[0]!);
    expect(second.editor.selected).toHaveBeenCalledExactlyOnceWith('caret in the new document');
    expect(second.editor.focus).toHaveBeenCalledExactlyOnceWith(undefined, { scrollIntoView: false });
  } finally { wrapper.unmount(); }
});

// Whatever ended the session: what was typed and never acknowledged stays on screen and is held to copy (COLL-2, COLL-4).
it.each([
  ['the server refused the change', 'Server odmítl poslední změny a dokument se přestal ukládat.'],
  ['the right to write went', '[READ_ONLY] Stránku už nesmíte upravovat.'],
])('keeps the unsent text when %s, also after the page is joined again', async (_, message) => {
  sessions.starts.push(doc('A', 'B'), doc('A', 'B'));
  const wrapper = mountWriter();
  try {
    await flushPromises();
    sessions.live[0]!.type(doc('A typed', 'B'));
    sessions.live[0]!.publish({ pendingChanges: 1 });
    sessions.live[0]!.publish({ lifecycle: 'failed', connection: 'failed', editable: false, error: { kind: 'collaboration', message, recoverable: false } });
    await flushPromises();
    expect(copies()).toEqual(['A typed\n\nB']);
    expect(unsentTexts.value[0]).toMatchObject({ account: 'u', pageId: 'p', title: 'Page' });
    expect((wrapper.getComponent({ name: 'StubEditor' }).props() as { modelValue: { document: unknown } }).modelValue.document).toEqual(doc('A typed', 'B'));
    await wrapper.get('.editor-connection-error button').trigger('click');
    await flushPromises();
    expect(copies()).toEqual(['A typed\n\nB']);
  } finally { wrapper.unmount(); }
});

it('holds the unsent text of a replaced page only until it is back in the new session', async () => {
  const replaced = { lifecycle: 'failed', connection: 'failed', editable: false, error: { kind: 'collaboration', message: '[SUPERSEDED] Replaced.', recoverable: false } } as const;
  sessions.starts.push(doc('A'), doc('A by AI'));
  const wrapper = mountWriter();
  try {
    await flushPromises();
    vi.mocked(joinPageCollaboration).mockRejectedValueOnce(new Error('Stránka není dostupná.'));
    sessions.live[0]!.type(doc('A typed'));
    sessions.live[0]!.publish({ pendingChanges: 1 });
    sessions.live[0]!.publish(replaced);
    await flushPromises();
    expect(copies()).toEqual(['A typed']);
    await wrapper.get('.editor-connection-error button').trigger('click');
    await flushPromises();
    expect(sessions.live[1]!.editor.commands.setContent).toHaveBeenCalledOnce();
    expect(copies()).toEqual([]);
  } finally { wrapper.unmount(); }
});

// A live editor's blocks carry the attributes of its plugins (the paragraph's `dependencies`), which only the editor's own value declares.
it.each([[false, 'A typed\n\nB'], [true, 'A typed\n\nB']])('writes the held text of a document with plugin attributes (unreadable: %s)', async (unreadable, expected) => {
  const typed = doc('A typed', 'B');
  for (const block of typed.content) Object.assign(block, { attrs: { dependencies: null } });
  sessions.starts.push(doc('A', 'B'));
  const wrapper = mountWriter();
  try {
    await flushPromises();
    sessions.live[0]!.type(typed);
    sessions.live[0]!.publish({ pendingChanges: 1 });
    sessions.unreadable = unreadable;
    sessions.live[0]!.publish({ lifecycle: 'failed', connection: 'failed', editable: false, error: { kind: 'collaboration', message: '[READ_ONLY] Stránku už nesmíte upravovat.', recoverable: false } });
    await flushPromises();
    expect(copies()).toEqual([expected]);
  } finally { wrapper.unmount(); sessions.unreadable = false; }
});

/** What the page's session hands over when its editor goes with unacknowledged typing (createSignalRMarkdownAdapter `onUnsent`). */
function leftBehind() {
  let settle!: (acknowledged: boolean) => void;
  const settled = new Promise<boolean>(resolve => { settle = resolve; });
  return { pendingChanges: 1, settled, settle, stop: vi.fn(() => settle(false)) };
}

it('goes on delivering the typing of a page that was left, and offers it to copy when that fails (COLL-1)', async () => {
  sessions.starts.push(doc('A'));
  const wrapper = mountWriter();
  await flushPromises();
  const onUnsent = vi.mocked(joinPageCollaboration).mock.calls[0]![4]!;
  sessions.live[0]!.type(doc('A typed'));
  sessions.live[0]!.publish({ pendingChanges: 1 });
  wrapper.unmount();
  const session = leftBehind();
  onUnsent(session);
  expect(session.stop).not.toHaveBeenCalled();
  expect(unsentTextLeft()).toBe(true);
  session.settle(false);
  await flushPromises();
  expect(copies()).toEqual(['A typed']);
});

it('asks before leaving only while the connection is down with typing the server does not have', async () => {
  sessions.starts.push(doc('A'));
  const wrapper = mountWriter();
  const status = () => wrapper.emitted('collaborationStatus')!.at(-1)![0] as { unsent: boolean };
  const editor = wrapper.vm as unknown as { resolveUnsent(): Promise<boolean> };
  const button = (name: string) => [...document.querySelectorAll('button')].find(item => item.textContent?.trim() === name)!;
  const writeText = vi.fn(() => Promise.resolve());
  Object.defineProperty(navigator, 'clipboard', { configurable: true, value: { writeText } });
  await flushPromises();
  const session = sessions.live[0]!;
  session.type(doc('A typed'));
  session.publish({ pendingChanges: 1 });
  // Connected: it is on its way, nothing to ask.
  expect(status().unsent).toBe(false);
  await expect(editor.resolveUnsent()).resolves.toBe(true);
  session.publish({ connection: 'reconnecting' });
  expect(status().unsent).toBe(true);
  let answer = editor.resolveUnsent();
  await flushPromises();
  button('Zůstat').click();
  await expect(answer).resolves.toBe(false);
  answer = editor.resolveUnsent();
  await flushPromises();
  button('Zkopírovat a odejít').click();
  await expect(answer).resolves.toBe(true);
  expect(writeText).toHaveBeenCalledWith(expect.stringContaining('A typed'));
  // Answered: the host goes on without asking again, until something else is typed.
  expect(status().unsent).toBe(false);
  session.publish({ connection: 'online', pendingChanges: 0 });
  session.publish({ connection: 'offline', pendingChanges: 1 });
  expect(status().unsent).toBe(true);
  answer = editor.resolveUnsent();
  await flushPromises();
  button('Zahodit').click();
  await expect(answer).resolves.toBe(true);
  // Discarded: dropped with the editor, neither delivered nor held.
  const onUnsent = vi.mocked(joinPageCollaboration).mock.calls[0]![4]!;
  wrapper.unmount();
  const left = leftBehind();
  onUnsent(left);
  expect(left.stop).toHaveBeenCalled();
  await flushPromises();
  expect(unsentTextLeft()).toBe(false);
  Reflect.deleteProperty(navigator, 'clipboard');
});
