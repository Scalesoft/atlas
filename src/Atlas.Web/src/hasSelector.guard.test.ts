import { readdirSync, readFileSync } from "node:fs";
import { join, relative, resolve } from "node:path";
import { describe, expect, it } from "vitest";

/*
 * Guard of page-wide restyles (3.6 perf F5, 5.4): Chrome checks a `:has()` rule again on every DOM change below its anchor (or beside it,
 * for `:has(+ …)`), and the rules add up. Anchored on the document root, on an element that holds the page editor or on a block of the
 * editor — `:has(> .x)` too — they made every change of a big page cost 43 ms of style instead of 0.6 ms (5.4, a 175 kB page: three
 * rules over the editor's blocks; `:root:has()` made every change of the sidebar cost 0.28 ms instead of 0.001 ms). The state goes on
 * that element as a class or an attribute where it changes instead (a decoration, the owning component). A `:has()` inside one
 * component (a picker's list, a settings row) stays cheap. Each is counted below per file and the counts only fall: a new one is
 * measured first (the style recalc of a DOM change in Chromium with and without it, on a big page and a page with tables) and listed.
 */

const sourceRoot = resolve(process.cwd(), "src");
const roots = [sourceRoot, resolve(process.cwd(), "../Atlas.Markdown/src")];
const EDITOR_ANCESTORS = ["atlas", "workspace", "workspace-content", "workspace-body", "document-body", "document-editor-surface", "atlas-document-editor", "md-editor", "editor-body", "paper", "paper-inner", "ProseMirror"];

/** Every remaining `:has(` per file (relative to src/Atlas.Web), measured cheap. Lower a count when one goes; never raise one. */
const ALLOWED: Record<string, number> = {
  "src/App.vue": 1,
  "src/components/boards/blocks/boardBlockLayouts.css": 2,
  "src/components/boards/canvas/BoardEdge.vue": 2,
  "src/components/boards/canvas/BoardNode.vue": 2,
  "src/components/boards/pickers/BoardPickList.vue": 2,
  "src/components/CollaboratorAvatars.vue": 3,
  "src/components/comments/CommentComposer.vue": 1,
  "src/components/comments/CommentThread.vue": 1,
  "src/components/comments/PageDiscussionPeek.vue": 2,
  "src/components/contacts/ContactDirectory.vue": 2,
  "src/components/contacts/ContactOverview.vue": 1,
  "src/components/library/SpaceCard.vue": 1,
  "src/components/library/SpaceCoverGallery.vue": 1,
  "src/components/PageHeaderCover.vue": 1,
  "src/components/PageLocationPicker.vue": 1,
  "src/components/personal/PersonalItems.vue": 1,
  "src/components/PersonalLibraryPanel.vue": 1,
  "src/components/publishing/PagePublicationState.vue": 2,
  "src/components/publishing/PublishControl.vue": 5,
  "src/components/settings/AppearanceIconBrowser.vue": 1,
  "src/components/settings/ChoiceCards.vue": 4,
  "src/components/settings/general/ai/AiSavedProfiles.vue": 1,
  "src/components/settings/general/OidcModule.vue": 1,
  "src/components/settings/jobs/JobListView.vue": 1,
  "src/components/settings/SearchableChoiceList.vue": 1,
  "src/components/settings/SearchableTags.vue": 1,
  "src/components/settings/settings.css": 11,
  "src/components/settings/SettingsListRow.vue": 3,
  "src/components/settings/SettingsRow.vue": 1,
  "src/components/settings/SettingsSection.vue": 1,
  "src/components/settings/SettingsShell.vue": 2,
  "src/components/SpaceDirectory.vue": 1,
  "src/components/SpacePageList.vue": 2,
  "src/components/ui/table/TableCell.vue": 1,
  "src/components/ui/table/TableHead.vue": 1,
  "src/print/print.css": 1,
  "src/projector/DeploymentBoardCard.vue": 1,
  "src/projector/requirementHeading.css": 1,
  "src/projector/RequirementSummaryCard.vue": 1,
  "src/shell.css": 7,
  "src/styles/refresh-theme.css": 3,
  "src/styles/refresh.css": 9,
  "../Atlas.Markdown/src/concealment/style.css": 1,
  "../Atlas.Markdown/src/features/timed/timedList.css": 1,
  "../Atlas.Markdown/src/plugins/diagrams/drawing.css": 3,
  "../Atlas.Markdown/src/plugins/secrets/style.css": 1,
  "../Atlas.Markdown/src/styles/drag.css": 2,
  // On a table's wrapper (its column count, its controls' state, a drag): within the noise on a page with 40 tables once the cell
  // selection's `.tableWrapper:has(.selectedCell) *::selection` went (that one alone: 1.9 ms instead of 0.5 ms per change).
  "../Atlas.Markdown/src/styles/tables.css": 6,
};

function files(dir: string): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const path = join(dir, entry.name);
    if (entry.isDirectory()) return entry.name === "node_modules" || entry.name === "dist" ? [] : files(path);
    return /\.(vue|css)$/.test(entry.name) ? [path] : [];
  });
}

/** Each source without its comments (a `//` one of a script too, never a URL's), by its path relative to src/Atlas.Web. */
const sources = roots.flatMap(root => files(root)).map(file => ({
  name: relative(resolve(process.cwd()), file).replaceAll("\\", "/"),
  text: readFileSync(file, "utf8").replace(/\/\*[\s\S]*?\*\//g, "").replace(/(^|[^:])\/\/.*$/gm, "$1"),
}));

describe(":has() selectors", () => {
  it("are never anchored on the root, on an element that holds the page editor or on a block of the editor", () => {
    const findings: string[] = [];
    // The compound right before `:has(`, e.g. `.md-editor:not(.x)` in `.md-editor:not(.x):has(...)`.
    const anchored = /([\w.#\-[\]="':()]*?):has\(/g;
    for (const { name, text } of sources) for (const match of text.matchAll(anchored)) {
      const compound = match[1]!.replace(/:not\([^)]*\)/g, "");
      const classes = [...compound.matchAll(/\.([\w-]+)/g)].map(found => found[1]!);
      // On or under a block of a page's editor: the rule's selector passes `.ProseMirror >`. A board item's own editor holds that one
      // item (boardBlockLayouts.css), measured cheap on a board.
      const selector = text.slice(0, match.index).split(/[{};]/).at(-1)!;
      const block = /(?<!\.board-block )\.ProseMirror(?::not\([^)]*\))*\s*>/.test(selector);
      if (block || classes.some(each => EDITOR_ANCESTORS.includes(each)) || /:root|^(html|body|main)(?![\w-])/.test(compound))
        findings.push(`${name}: ${match[0]}`);
    }
    expect(findings).toEqual([]);
  });

  it("are only the measured ones, and their counts only fall", () => {
    const counts = Object.fromEntries(sources.map(({ name, text }) => [name, (text.match(/:has\(/g) ?? []).length] as const).filter(([, count]) => count > 0));
    expect(counts, "a new :has() is measured first and listed in ALLOWED; one that went lowers its file's count").toEqual(ALLOWED);
  });
});
