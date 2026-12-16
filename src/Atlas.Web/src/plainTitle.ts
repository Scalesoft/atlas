// Its own module, with no imports: the shell, a print and a public page read titles without the API client or the editor.
const ENTITIES: Record<string, string> = { amp: "&", lt: "<", gt: ">", quot: "\"", apos: "'", nbsp: " " };

/**
 * The plain-text projection of a title (every text of an object is inline Markdown): what a list, a tooltip, a sort and a graph
 * card show as its words. Marks, links, escapes and entities (the editor writes `<`, `>` and `&` as entities) are gone. One line is a
 * title: a start that would open a block stays its text, as InlineMarkdown and the server (InlineMarkdownText.Plain) read it; several
 * lines (a comment, a note) lose their block prefixes.
 */
export function plainTitle(markdown: string | null | undefined): string {
  const lines = (markdown ?? "").split("\n");
  return (lines.length > 1 ? lines.map(line => line.replace(/^\s*(?:#{1,6}\s+|>\s?|[-+*]\s+|\d+[.)]\s+)/, "")) : lines)
    .join(" ")
    .replace(/!?\[([^\]]*)\]\([^)]*\)/g, "$1")
    .replace(/<((?:https?|mailto):[^\s<>]+)>/gi, "$1")
    .replace(/(\*\*|__|~~)(?=\S)(.+?)(?<=\S)\1/g, "$2")
    .replace(/(?<![\w\\*])([*_])(?=\S)(.+?)(?<=\S)\1(?![\w*])/g, "$2")
    .replace(/`([^`]+)`/g, "$1")
    .replace(/\\([\\`*_{}[\]()#+.!|<>~=$:-])/g, "$1")
    .replace(/&(?:#(\d+)|#x([\da-f]+)|([a-z]+));/gi, (entity, decimal?: string, hex?: string, name?: string) =>
      decimal ? String.fromCodePoint(Number(decimal)) : hex ? String.fromCodePoint(parseInt(hex, 16)) : ENTITIES[name!.toLowerCase()] ?? entity)
    .replace(/\s+/g, " ").trim();
}
