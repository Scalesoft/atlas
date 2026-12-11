import { afterEach, expect, it, vi } from 'vitest';
import { computed, defineComponent, h, onMounted, ref } from 'vue';
import { flushPromises, mount } from '@vue/test-utils';
import type { MarkdownEditorState } from '@atlas/markdown/core';
import DocumentEditor from './DocumentEditor.vue';
import { emptyDocument } from '../document';

const doc = (...texts: string[]) => ({ type: 'doc', content: texts.map(text => ({ type: 'paragraph', content: [{ type: 'text', text }] })) });
type Doc = ReturnType<typeof doc>;
// Each shared session: the document its editor starts from, its editor (setContent recorded) and a way to publish its state.
const sessions = vi.hoisted(() => ({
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
    props: ['modelValue', 'collaboration', 'readonly'], emits: ['created'],
    setup(props, { expose, emit }) {
      const shared = !!props.collaboration;
      let current = shared ? sessions.starts.shift()! : undefined;
      // A ProseMirror document is immutable: typing makes a new one.
      const node = (value?: Doc) => ({ toJSON: () => value! });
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
      const controller = { get state() { return state; }, query: () => ({ enabled: false }), getValue: () => (shared ? { ...emptyDocument(), document: current } : props.modelValue),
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
afterEach(() => { vi.clearAllMocks(); sessions.live.length = 0; sessions.starts.length = 0; });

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
