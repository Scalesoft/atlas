// Mermaid's SVG as an inline drawing (docs/diagrams-5.4-analysis.md § 4.5): selectable labels, Ctrl+F, screen readers and
// sharp text. As an <img> nothing in it could run; as DOM it could, so the output passes an allowlist first even though
// Mermaid already renders with securityLevel 'strict' and without HTML labels. The drawing lives in a shadow root, so its
// <style> and the page's styles do not meet.

const SVG = 'http://www.w3.org/2000/svg', HTML = 'http://www.w3.org/1999/xhtml'
// `a`: Mermaid wraps a node with a link (`click A href`) in one; dropping it dropped the node. Its href survives only as `#…`.
const svgElements = new Set(['svg', 'a', 'g', 'path', 'rect', 'circle', 'ellipse', 'line', 'polyline', 'polygon', 'text', 'tspan', 'textPath', 'style',
  'defs', 'marker', 'title', 'desc', 'clipPath', 'linearGradient', 'radialGradient', 'stop', 'use', 'symbol', 'pattern', 'mask', 'filter',
  'feDropShadow', 'feGaussianBlur', 'feOffset', 'feMerge', 'feMergeNode', 'feFlood', 'feComposite', 'feBlend', 'feColorMatrix', 'foreignObject'])
// Labels some diagram kinds still draw as HTML inside foreignObject; Mermaid has run them through DOMPurify already.
const htmlElements = new Set(['div', 'span', 'p', 'br', 'b', 'strong', 'i', 'em', 'code', 'small', 'sub', 'sup'])
const linkAttributes = new Set(['href', 'xlink:href'])

/**
 * CSS without imports and without anything the inserted drawing would fetch (`url(#marker)` stays). Escapes go first (`u\\72l(`
 * would be `url(`), then the image functions. Mermaid's own render sees the author's CSS before this: in its frame, whose policy fetches
 * nothing (frame.ts), or, where the page draws itself, in its scratch element after `withoutFetches` (problems.ts) took out what it names.
 */
export const safeCss = (css: string) => css.replace(/\\(?:[\da-f]{1,6}\s?|.)/gi, '').replace(/@import[^;]*;?/gi, '')
  .replace(/expression\s*\(/gi, '(').replace(/(?:-webkit-)?image(?:-set)?\s*\(/gi, '(').replace(/url\(\s*(['"]?)(?!#)[^)]*\)/gi, 'none')
  // The drawing's own rules never reach its host (the shadow root's box on the page): such a selector matches nothing.
  .replace(/:host(?:-context)?\b|::slotted\b/gi, ':not(*)')
  // A url( or src( left (CSS reads an unterminated one to the end of the text) goes with what it names.
  .replace(/\b(?:url|src)\(\s*(?!['"]?#)[^)]*\)?/gi, 'none')
/** A presentation attribute (`fill`, `stroke`…) that spells a CSS call with escapes (`u\72l(`): Mermaid writes none; it is dropped. */
const escapedCall = (name: string, value: string) => name !== 'style' && value.includes('\\') && value.includes('(')

function clean(element: Element): void {
  for (const child of [...element.children]) {
    const allowed = child.namespaceURI === SVG ? svgElements.has(child.localName) : child.namespaceURI === HTML && htmlElements.has(child.localName)
    if (!allowed) { child.remove(); continue }
    for (const attribute of [...child.attributes]) {
      const name = attribute.name.toLowerCase(), value = attribute.value
      if (name.startsWith('on') || /^\s*(?:javascript|vbscript|data):/i.test(value)
        || (linkAttributes.has(name) && !value.trim().startsWith('#')) || escapedCall(name, value)) child.removeAttribute(attribute.name)
      else if (name === 'style' || /url\s*\(/i.test(value)) child.setAttribute(attribute.name, safeCss(value))
    }
    if (child.localName === 'style') child.textContent = safeCss(child.textContent ?? '')
    clean(child)
  }
}

/** The corner of every kind's boxes: `themeCss` rounds a `rect` to it, and `roundBoxes` makes a `rect` of the boxes Mermaid draws as paths. */
export const boxRadius = 8

/**
 * What Mermaid's own stylesheets leave different between the kinds, said once after them (Mermaid appends the theme CSS last; a
 * selector here is as specific as theirs or one class more): the same corner on a flowchart node, a state, a class and an entity
 * (a state diagram rounds to 5 on its own), one background for the label of a relation, a transition or an edge (class and state
 * tinted it, flowchart and ER did not), the name of a class a step lighter than bold, the lines inside an entity as thin as the
 * others (rough.js draws them 1.3 px) and the circles of an ER relationship in the paper colour (Mermaid fills them white, a bright
 * dot in the dark theme).
 */
export const themeCss = (paper: string) => `
.node rect, .actor, .node rect.basic.label-container { rx: ${boxRadius}; ry: ${boxRadius}; }
.edgeLabel rect.background { fill: ${paper}; opacity: .5; }
[id*="_er-"] circle { fill: ${paper}; }
.node .outer-path path, .node .row-rect-odd path, .node .row-rect-even path, .node .divider path { stroke-width: 1px; }
.node .label-group .label { font-weight: 600 !important; }`

const rectangle = /^M-?[\d.e+-]+[ ,]-?[\d.e+-]+(?:L-?[\d.e+-]+[ ,]-?[\d.e+-]+){3}Z?$/i
/** The box of a path that is exactly an axis-aligned rectangle (`M x y L x y L x y L x y`, what rough.js draws at roughness 0). */
function rectangleOf(path: Element) {
  const d = (path.getAttribute('d') ?? '').replace(/\s*([A-Za-z])\s*/g, '$1').trim()
  if (!rectangle.test(d)) return undefined
  const [x0, y0, x1, y1, x2, y2, x3, y3] = d.match(/-?\d*\.?\d+(?:e[+-]?\d+)?/gi)!.map(Number)
  if (y0 !== y1 || x1 !== x2 || y2 !== y3 || x3 !== x0) return undefined
  return { x: Math.min(x0!, x1!), y: Math.min(y0!, y2!), width: Math.abs(x1! - x0!), height: Math.abs(y2! - y0!) }
}

/**
 * Mermaid draws a class box and an entity with attributes as rough.js paths: square, and (in a class diagram) stroked twice by the
 * theme's `.node path`, so they looked heavier than the `rect` of a flowchart node, a state or an entity without attributes. Each
 * such rectangle becomes that `rect` (rounded by `themeCss`). The rows of an entity keep their square corners and are clipped to the
 * rounded box. Anything that is not a plain rectangle (hand-drawn look, a hexagon, a state's circle) is left as it is.
 */
function roundBoxes(root: Element) {
  const doc = root.ownerDocument, id = root.getAttribute('id') || 'md-diagram'
  let count = 0
  for (const outline of root.querySelectorAll('g.node > g.outer-path')) {
    const path = outline.querySelector('path'), box = path && rectangleOf(path)
    if (!box) continue
    const rect = doc.createElementNS(SVG, 'rect')
    rect.setAttribute('class', 'basic label-container')
    for (const [name, value] of Object.entries({ ...box, rx: boxRadius, ry: boxRadius })) rect.setAttribute(name, String(value))
    const node = outline.parentElement!
    const rows = [...node.children].filter(child => /\brow-rect-(?:odd|even)\b/.test(child.getAttribute('class') ?? ''))
    if (rows.length) {
      const clip = doc.createElementNS(SVG, 'clipPath')
      clip.setAttribute('id', `${id}-box-${count++}`)
      clip.append(rect.cloneNode())
      node.prepend(clip)
      for (const row of rows) row.setAttribute('clip-path', `url(#${clip.getAttribute('id')})`)
    }
    outline.replaceWith(rect)
  }
}

/**
 * Mermaid sizes its SVG to the container (`width="100%"`, `useMaxWidth`). Such a drawing has no natural size, so a
 * two-node flow was stretched to the whole column with huge text. The viewBox size becomes its natural size; the
 * stylesheet then fits it to the column width and 640 px of height, keeping the proportions, on the page never below half of it
 * (drawing.css). False without a viewBox.
 */
function naturalSize(root: Element): boolean {
  const box = (root.getAttribute('viewBox') ?? '').trim().split(/[\s,]+/).map(Number)
  const width = box[2] ?? 0, height = box[3] ?? 0
  if (box.length !== 4 || !box.every(Number.isFinite) || width <= 0 || height <= 0) return false
  root.setAttribute('width', String(Math.ceil(width))); root.setAttribute('height', String(Math.ceil(height)))
  // The editor's preview keeps a readable scale and scrolls instead (drawing.css :host([data-zoomed])).
  ;(root as unknown as SVGSVGElement).style?.setProperty('--md-natural-width', `${Math.ceil(width)}px`)
  ;(root as unknown as SVGSVGElement).style?.setProperty('--md-natural-ratio', String(Math.ceil(width) / Math.ceil(height)))
  root.setAttribute('data-natural', '')
  ;(root as unknown as SVGSVGElement).style?.removeProperty('max-width')
  return true
}

// HTML, not XML: Mermaid serializes its SVG as HTML (`&nbsp;` in a label, `xlink:href` without its declaration), which XML refuses.
function parse(svg: string, view: Window & typeof globalThis) {
  const root = new view.DOMParser().parseFromString(svg, 'text/html').body.firstElementChild
  return root?.localName === 'svg' && root.namespaceURI === SVG ? root : undefined
}

/**
 * The ring of a line focused from the keyboard (drawing.css): the line's wide hit stroke, drawn 11 px wide, loses its middle to this filter,
 * which leaves a rim of 2 px, so a gap of 2 px each side of the line shows between the ring and the line (the board's connectors wear the
 * same). The region is the drawing's own: a horizontal line has a bounding box of no height, and the default region (the box) would be empty.
 */
function ringFilter(root: Element) {
  const box = (root.getAttribute('viewBox') ?? '').trim().split(/[\s,]+/).map(Number)
  if (box.length !== 4 || !box.every(Number.isFinite)) return
  const doc = root.ownerDocument, filter = doc.createElementNS(SVG, 'filter')
  const [x, y, width, height] = [box[0]! - 20, box[1]! - 20, box[2]! + 40, box[3]! + 40]
  for (const [name, value] of Object.entries({ id: 'md-edge-ring', filterUnits: 'userSpaceOnUse', x, y, width, height, 'color-interpolation-filters': 'sRGB' })) filter.setAttribute(name, String(value))
  const erode = doc.createElementNS(SVG, 'feMorphology'), cut = doc.createElementNS(SVG, 'feComposite')
  for (const [name, value] of Object.entries({ in: 'SourceGraphic', operator: 'erode', radius: 2, result: 'inner' })) erode.setAttribute(name, String(value))
  for (const [name, value] of Object.entries({ in: 'SourceGraphic', in2: 'inner', operator: 'out' })) cut.setAttribute(name, String(value))
  filter.append(erode, cut)
  const defs = doc.createElementNS(SVG, 'defs'); defs.append(filter); root.prepend(defs)
}

/** Mermaid's SVG as a node of `doc`: naturally sized and with nothing in it that runs or fetches. Undefined when it is no SVG. */
export function diagramDrawing(svg: string, doc: Document): SVGSVGElement | undefined {
  const view = doc.defaultView
  if (!view?.DOMParser) return undefined
  const root = parse(svg, view)
  if (!root) return undefined
  naturalSize(root)
  for (const attribute of [...root.attributes]) {
    if (attribute.name.toLowerCase().startsWith('on') || escapedCall(attribute.name.toLowerCase(), attribute.value)) root.removeAttribute(attribute.name)
    else if (attribute.name === 'style' || /url\s*\(/i.test(attribute.value)) root.setAttribute(attribute.name, safeCss(attribute.value))
  }
  clean(root)
  roundBoxes(root)
  ringFilter(root)
  return doc.importNode(root, true) as unknown as SVGSVGElement
}
