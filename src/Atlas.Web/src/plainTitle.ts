// Its own module, with no imports: the shell, a print and a public page read titles without the API client or the editor.
/**
 * The plain-text projection of a title (every text of an object is inline Markdown): what a list, a tooltip, a sort and a graph
 * card show as its words. Marks, links and escapes are gone, block prefixes too.
 */
export function plainTitle(markdown: string | null | undefined): string {
  return (markdown ?? "").split("\n").map(line => line.replace(/^\s*(?:#{1,6}\s+|>\s?|[-+*]\s+|\d+[.)]\s+)/, ""))
    .join(" ")
    .replace(/!?\[([^\]]*)\]\([^)]*\)/g, "$1")
    .replace(/(\*\*|__|~~)(?=\S)(.+?)(?<=\S)\1/g, "$2")
    .replace(/(?<![\w\\*])([*_])(?=\S)(.+?)(?<=\S)\1(?![\w*])/g, "$2")
    .replace(/`([^`]+)`/g, "$1")
    .replace(/\\([\\`*_{}[\]()#+.!|<>~-])/g, "$1")
    .replace(/\s+/g, " ").trim();
}
