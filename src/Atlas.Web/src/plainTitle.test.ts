import { expect, it } from "vitest";
import { plainInlineMarkdown } from "@atlas/markdown/core";
import { plainTitle } from "./plainTitle";

// plainTitle stays import-free for the shell, print and the public page; the editor has the same projection for its components'
// names (a diagram's caption, a chart's title). One rule: the two read every line alike.
it("reads a title as the editor's plain projection of a line does", () => {
  for (const text of ["Audit – **komponenty** a `kód`", "1. Úvod", "# Není nadpis", "A -&gt; B &amp; C", "~~starý~~ _nový_ [odkaz](https://example.test)",
    "snake_case a \\*hvězda\\*", "Plán\n- úkol\n> citace", "", "Cena == 5 $ :ok:", "Viz <https://example.test/a> a <mailto:a@example.test>", "1\\) a"]) {
    expect(plainTitle(text)).toBe(plainInlineMarkdown(text));
  }
});
