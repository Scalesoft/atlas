# UX concepts: one component per concept

Once Atlas introduces an interaction concept, every page, board, object and settings screen uses the same component and
behaviour for it. A new variant needs a reason in the component gallery (`/?gallery=1`, P16). Detailed rules:
[interaction-rules.md](interaction-rules.md). Phone = viewport at most 760 px (owner decision D1; AGENTS.md still says 680 px and is to be aligned).
Motion uses tokens only (`--atlas-motion-*`) and reduced motion is respected everywhere. Items marked "pending" wait for the owner.

| Concept | Canonical component | Behaviour rules |
|---|---|---|
| Panel beside the page (detail, discussion, history summary, assistant, person) | `WorkspaceSidePanel` via `useWorkspacePanel().show()` ("the dock") | Trigger toggles; one panel at a time; no click-outside close; Esc closes after inner fields; focus returns to the opener, else `main`; slides from its edge, page moves by FLIP; covers the screen on phone. Everything "beside the page" is the dock. |
| Wide tool that temporarily replaces the page (history compare, OpenAPI, readership heatmap) | `AppDialog size="side"` | Modal; the owner decides on `close` (Esc, backdrop, button); full width on phone. Not for anything the user keeps working next to. |
| Dialog (question, form, irreversible action) | `AppDialog`; `ConfirmDialog`, `ReauthDialog` | Modal; `[autofocus]` then first field; focus returns to the opener; `ConfirmDialog` may also carry a non-destructive question (`destructive=false`). |
| Unsaved work | `UnsavedChangesDialog` (Zůstat / Zahodit / Použít) | One dialog for leaving a dirty form; drafts outside forms use `lib/unsavedWork.ts`. |
| Popover anchored to a control | App: `ui/popover`; document: editor popovers; boards: same look | Click outside or Esc closes; focus returns to the trigger. |
| Actions menu "Co s tím jde dělat" (P2) | Editor intentions menu; list rows use `RowActionsMenu` | Ctrl+Space, Alt+Enter, Ctrl+., Shift+F10, menu key, right button; first row preselected; typing filters. |
| Visible "..." / "Nový" / choice menu | `ActionDisclosure`, `ActionMenu`, `FilterMenu` in the editor menu look | No title, no x; non-modal; works inside dialogs; 44 px rows on phone. |
| Label of an icon-only button | `ui/tooltip` (also on keyboard focus); menu triggers keep `title` | Hover or focus; not shown on touch. |
| Notification | `useToast` (4 s, errors 8 s, `undo` = "Zpět"); settings frame and profile: result bar via `flash`, everywhere else a toast | Never steals focus. Reversible action: always a toast with "Zpět". The publication state of a page becomes a toast. |
| Delete | Trash plus toast "Zpět"; `ConfirmDialog` only when irreversible or when the user cannot restore | Permanent deletion without trash is "Smazat trvale". Undo instead of confirmation for those who may restore. |
| Loading | `LoadingSkeleton`, `LoadingRegion`, `LoadingNote`; `ui/button busy` for actions | Show at once with a sized skeleton; no hand-made spinners or bare "Načítání...". |
| Empty / error | `EmptyState`, `ErrorState` with Retry; `.notice.error` plus link button in compact rows | A failed region offers Retry. |
| List of items | `SettingsList` + `SettingsListRow`, `TrashList`; columns: `ui/table` or `div role=table` | Arrow keys between rows; Delete and F2 act on the row. |
| Bulk selection | `settings/BulkSelectBar` + `useBulkSelection` (`ui/checkbox` on hover or focus; Space via `rowKeys`); bar above the list | Start by ticking, no separate "Vybrat" mode. |
| Search field / picker (P8) | `SearchField` in app chrome, `md-input` in editor and board panels; `useSearchKeys` | First result preselected; Enter takes it; first Esc clears, second closes. |
| View switch / tabs | `OptionPills`, `SettingsTabs`, dock tabs | Radiogroup: one Tab stop, arrows select. Board dock tabs follow the page order. |
| Status / date / person | `StatusBadge` (icon plus word); `formatDate.ts`; `SubjectAvatar` | Date: list row "ago" plus exact title; table column short date plus title; detail date and time. Every user in their own colour. |
| Load more | `LoadMoreButton`, "Načíst další" | Automatic only in search. |
| Discussion | `PageDiscussionButton` + `CommentThread` in the dock | Pages and boards alike; phone: page below content, board in the dock. One board item: „Diskuse“ in its actions menu, as an object's. |
| Who else edits now | `CollaboratorAvatars` in the top bar, before Diskuse | Pages and boards alike: everyone with the document open to edit (page: its Yjs awareness; board: a heartbeat on its view session `board:{id}`), a click goes to their pointer. Avatars on a board card say who edits that card's object, not the board. |
| Contact card | Editor block and `ContactCard` render the same data | Change one, check the other. |
| Line of a record with a drawn label (a requirement's Kdo, Závisí na, Blokuje, Blokováno) | `projector/requirementLineWidgets.ts`: `RequirementPartyLine`, `RequirementBlockerLine`, `createDependencyLine`; the heading's „+“ is the editor's choice menu (`openMarkdownRowMenu`), as its other chips | Labels drawn in one column, the written part reads as text; Enter saves, Esc returns what was there, leaving saves. Links are typed like tags (`createSuggestionList`, a name nobody has is offered as new). Open (Detail M) under the heading, folded (S) a chip opens the same line in a panel. Every change is one editor step. |
| Person dock (a person clicked anywhere) | `showContactDetail(id, store, { match, edit })` → `ContentDetail` with `PersonKnowledge` | One dock for every person: search results, Knihovna → Lidé, a board card, a tree node, the page's person card. E-mail first (`data-autofocus`); „Shoda s dotazem“ only when a search opened it; „Upravit znalosti“ swaps the bars for `SkillListEditor`. A modal closing over it hands its focus to the dock (`lib/modalFocus`). |
| Person found by knowledge | `PersonCandidateRow` (`dense` in Ctrl K) inside `PeopleResults` | Exact topic above related ones always; the asked topic is not repeated in the row; level only as dots, its word in `title`/`aria-label`; one line of facts, no first person, no judgement. One preselected result for the screen, Enter opens it. |
| Level of knowledge | `SkillLevelDots` with `levelLabel` on its wrapper | 1–5 dots only: Základy · Prakticky · Samostatně · Pokročile · Expert in the label. A level is optional: „Úroveň neuvedena“, no dots. |
| Knowledge of a person, edited | `SkillListEditor` in the person dock | Several topics at once, optional level (a second press clears it), product, note and visibility on the active row; 1–5, ←/→, ↑/↓, Del, Ctrl+Enter, Esc asks when dirty; one request for the changed rows, toast „Zpět“. |
| Knowledge of everybody at a glance | `SkillClusters` | A card per topic category in its tone, topics as buttons with people counts; a pick searches the topic. Lists of buttons, no graph. |
| A topic's management | `TopicDock` via `showTopicDock(id)` | Category (anybody, toast „Zpět“), spellings, links, related topics, „Možný duplikát → Sloučit“ from 0.93, its people. Opened from the topic's chip of a result. |
