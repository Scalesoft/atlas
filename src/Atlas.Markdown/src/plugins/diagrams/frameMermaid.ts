// Mermaid for the diagrams' render frame as the host's own lazy chunks (frame.ts). The page imports this module only to learn its URL;
// the frame loads it as a module script, and there it hands the frame's script (diagramFrame.js) the way to Mermaid: the same chunks
// the page itself would load, which the browser then has in its cache for both.
export const frameMermaidUrl = import.meta.url
const frame = (globalThis as { mdDiagramFrame?: { load?: () => Promise<unknown> } }).mdDiagramFrame
if (frame) frame.load = () => import('mermaid').then(module => module.default)
