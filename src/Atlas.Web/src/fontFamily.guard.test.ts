// @vitest-environment node
import { readdirSync, readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { join, relative, resolve } from "node:path";
import { describe, expect, it } from "vitest";

/*
 * Guard of the app's typeface: main.ts loads DM Sans from @fontsource-variable, which registers it under its own family name. The app
 * named "DM Sans" instead, a family nobody registers, so every screen (and every diagram, which measures its text in that font) drew in
 * the system font. The family is named once, in the token --atlas-font-sans (shell.css); everything else takes the token.
 */

const sourceRoot = resolve(process.cwd(), "src");
const registered = readFileSync(createRequire(import.meta.url).resolve("@fontsource-variable/dm-sans/index.css"), "utf8")
  .match(/font-family:\s*'([^']+)'/)![1]!;

function files(dir: string): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const path = join(dir, entry.name);
    if (entry.isDirectory()) return entry.name === "node_modules" ? [] : files(path);
    return /\.(vue|css)$/.test(entry.name) ? [path] : [];
  });
}

describe("typeface", () => {
  it("names the family the loaded font registers, once, in the app's font token", () => {
    const shell = readFileSync(join(sourceRoot, "shell.css"), "utf8");
    expect(shell).toMatch(new RegExp(`--atlas-font-sans:\\s*"${registered}",`));
  });

  it("is also what the root's --font-sans carries: Tailwind's theme sets it to a system stack, which the editor's body-level toolbars and menus inherit", () => {
    const tailwind = readFileSync(join(sourceRoot, "styles/tailwind.css"), "utf8");
    expect(tailwind).toMatch(/:root\s*\{[^}]*--font-sans:\s*var\(--atlas-font-sans\)/);
  });

  it("is the font of every editor surface: the editor's themes name Inter (at no specificity), the app gives them its token once", () => {
    // The board's selection toolbar, palette, settings and menus are editor surfaces too (.md-editor): they drew in Inter.
    const shell = readFileSync(join(sourceRoot, "shell.css"), "utf8").replace(/\/\*[\s\S]*?\*\//g, "");
    expect(shell).toMatch(/(^|\n)\.md-editor\s*\{[^}]*--font-sans:\s*var\(--atlas-font-sans\)/);
  });

  // 5.4: not only the one wrong name: a quoted family in a font declaration anywhere but the token (shell.css) and the print stylesheet
  // (a sheet of its own) is a second place that names a typeface (the release demos named "DM Sans Variable" and "Cascadia Code").
  it("is named in no font declaration outside the token and the print sheet", () => {
    const findings: string[] = [];
    for (const file of files(sourceRoot)) {
      const name = relative(sourceRoot, file).replaceAll("\\", "/");
      if (name === "shell.css" || name === "print/print.css") continue;
      const text = readFileSync(file, "utf8").replace(/\/\*[\s\S]*?\*\//g, "");
      for (const match of text.matchAll(/(?<![\w-])font(?:-family)?\s*:\s*([^;}\n]*)/g)) {
        const quoted = match[1]!.replace(/var\([^)]*\)/g, "").match(/["'][A-Za-z][^"']*["']/);
        if (quoted && !/^\s*["'](?:\w+["'])?\s*$/.test(match[1]!)) findings.push(`${name}: ${match[0].slice(0, 80)}`);
      }
    }
    expect(findings).toEqual([]);
  });

  it("is never named by a family nobody registers", () => {
    const findings: string[] = [];
    for (const file of files(sourceRoot)) {
      const text = readFileSync(file, "utf8").replace(/\/\*[\s\S]*?\*\//g, "");
      for (const match of text.matchAll(/["']DM Sans["']/g)) findings.push(`${relative(sourceRoot, file)}: ${text.slice(match.index, match.index + 40)}`);
    }
    expect(findings).toEqual([]);
  });
});
