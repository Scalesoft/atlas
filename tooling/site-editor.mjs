// Builds the editor playground of the promo page: the real page editor of Atlas (@atlas/markdown with the page's own content
// plugins), on a sample page in English, as a static page site/editor/ the home page embeds. Nothing leaves the visitor's browser:
// no server, no upload, no collaboration. Run from the repository root with the web dependencies in place (pnpm install in
// src/Atlas.Web; the editor's dist is built by `pnpm run build:editor` there):
//   node tooling/site-editor.mjs
// It writes an entry page into src/Atlas.Web for the time of the build and removes it again. site/editor is not committed:
// the Pages workflow runs this on every deploy.
import { readdirSync, rmSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';

const root = process.cwd(), web = resolve(root, 'src/Atlas.Web'), out = resolve(root, 'site/editor');

const html = `<!doctype html>
<html lang="en" data-mode="dark"><head><meta charset="UTF-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="robots" content="noindex"><title>Atlas editor</title></head>
<body><div id="app"></div><script type="module" src="/src/sitePlayground.ts"></script></body></html>
`;

const entry = `// Written by tooling/site-editor.mjs for the time of a build: the page editor on a sample page, for the promo page.
// The tool's language is English here; the cookie is scoped to this page, so nothing else on the site sees it.
document.cookie = \`atlas-language=en;path=\${location.pathname.replace(/[^/]*$/, "")};samesite=lax\`;
const [{ createApp, h, ref }, { MarkdownEditor }, widgets, setup, i18n] = await Promise.all([
  import("vue"), import("@atlas/markdown/vue"), import("./documentWidgets"), import("./editor/editorSetup"), import("./i18n"),
  import("@fontsource-variable/dm-sans"), import("@atlas/markdown/styles/base.css"), import("@atlas/markdown/themes/midnight.css"),
  import("./styles/tailwind.css"), import("./shell.css"), import("./styles/palettes.css"), import("./styles/appearance.css"),
  import("./motion.css"), import("./styles/refresh.css"), import("./styles/refresh-theme.css"),
]);
await i18n.textsLoaded();

const text = (value: string, ...marks: string[]) => ({ type: "text", text: value, ...(marks.length ? { marks: marks.map((type) => ({ type })) } : {}) });
const p = (...content: object[]) => ({ type: "paragraph", content });
const task = (checked: boolean, value: string) => ({ type: "taskItem", attrs: { checked }, content: [p(text(value))] });
const cell = (value: string, header = false) => ({ type: header ? "tableHeader" : "tableCell", content: [p(text(value))] });
const row = (cells: string[], header = false) => ({ type: "tableRow", content: cells.map((value) => cell(value, header)) });
const page = ref({
  format: "atlas-rich", version: 1, plugins: [{ id: "diagrams", version: 2 }],
  document: { type: "doc", content: [
    { type: "heading", attrs: { level: 1 }, content: [text("Release checklist")] },
    p(text("Just start typing. "), text("Bold", "bold"), text(", "), text("italic", "italic"), text(" and "), text("code", "code"),
      text(" come as you write them in Markdown, and "), text("/", "code"), text(" opens every block: tables, diagrams, charts, formulas, callouts.")),
    { type: "taskList", content: [task(true, "Tests green on develop"), task(true, "Notes written for users"), task(false, "Tag and publish the image")] },
    { type: "diagram", attrs: { data: { version: 1, source: "flowchart LR\\n  A[Feature branch] --> B[develop] --> C[main] --> D[Release]", caption: "How a change ships" } } },
    { type: "table", content: [row(["Release", "Highlights"], true), row(["5.3 Vanilla", "Kanban, people, dependencies"]), row(["5.2 Ume", "Verified pages, content health"])] },
    p(text("Try it: select a word, type "), text("## ", "code"), text(" at the start of a line, or press "), text("/", "code"), text(".")),
  ] },
});
const plugins = widgets.atlasContentPlugins({ kind: "edit", canWrite: () => true });
const theme = setup.useEditorTheme;
const style = document.createElement("style");
style.textContent = \`:root{color-scheme:dark}html,body{margin:0;background:#0c1638}body{font-family:'DM Sans Variable',system-ui,sans-serif}
#app{padding:4px 0 8px}.atlas-document-editor{max-width:780px;margin:0 auto}
/* the promo page's navy instead of the app's grey: the app's own palette tokens, which the editor follows (styles/palettes.css) */
html:root[data-mode="dark"]{--atlas-hue:262;--canvas:#0c1638;--surface:#0c1638;--sidebar:#0e1a40;--raised:#15244f;--hover:#1a2a5c;--line:#26366a;
--input-line:#5566a0;--muted:#a7b1d6;--text:#eef2ff;--accent-soft:#1d3366;--line-solid:#2a3a6e}
html,body,.atlas{background:#0c1638}html,body,#app,.atlas{height:auto!important;min-height:0!important}.atlas{display:block!important}
/* the promo page draws the window; the editor's own paper frame would be a second one */
.atlas-document-editor.md-editor.paper{border-color:transparent;box-shadow:none;border-radius:0}\`;
document.head.append(style);
createApp({
  setup() { const themeClass = theme(); return () => h("div", { class: "atlas" }, [h(MarkdownEditor as never, {
    modelValue: page.value, "onUpdate:modelValue": (value: never) => { page.value = value; }, profile: "rich", ariaLabel: "Try the Atlas editor",
    plugins, ...setup.editorChrome, fullscreenable: false, class: [themeClass.value, "atlas-document-editor"] })]); },
}).mount("#app");
`;

const htmlPath = resolve(web, 'site-editor.html'), entryPath = resolve(web, 'src/sitePlayground.ts');
writeFileSync(htmlPath, html); writeFileSync(entryPath, entry);
try {
  const { build, loadConfigFromFile } = await import(pathToFileURL(createRequire(resolve(web, 'package.json')).resolve('vite')).href);
  // the application's own configuration (aliases, the icon pack, Vue, Tailwind) without what only the application's bundle checks and boots
  const { config } = await loadConfigFromFile({ command: 'build', mode: 'production' }, resolve(web, 'vite.config.ts'), web);
  const appOnly = new Set(['atlas-bundle', 'atlas-boot-html']);
  await build({
    ...config, configFile: false, root: web, base: './', logLevel: 'warn', publicDir: false,
    plugins: config.plugins.flat().filter((plugin) => plugin && !appOnly.has(plugin.name)),
    build: { ...config.build, outDir: out, emptyOutDir: true, rolldownOptions: { input: { index: htmlPath } } },
  });
  // the entry page under its own name, as the site embeds it
  const files = readdirSync(out);
  if (files.includes('site-editor.html')) {
    const { renameSync } = await import('node:fs');
    renameSync(join(out, 'site-editor.html'), join(out, 'index.html'));
  }
  console.log(`wrote site/editor (${readdirSync(join(out, 'assets')).length} assets)`);
} finally {
  rmSync(htmlPath, { force: true }); rmSync(entryPath, { force: true });
}
