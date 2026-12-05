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
 * would be `url(`), then the image functions. Mermaid's own render in its scratch element sees the author's CSS before this, as it
 * always did (a deviation recorded in the 5.4 plan).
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

/**
 * Mermaid sizes its SVG to the container (`width="100%"`, `useMaxWidth`). Such a drawing has no natural size, so a
 * two-node flow was stretched to the whole column with huge text. The viewBox size becomes its natural size; the
 * stylesheet then caps it at the column width (and at 640 px height), keeping the proportions. False without a viewBox.
 */
function naturalSize(root: Element): boolean {
  const box = (root.getAttribute('viewBox') ?? '').trim().split(/[\s,]+/).map(Number)
  const width = box[2] ?? 0, height = box[3] ?? 0
  if (box.length !== 4 || !box.every(Number.isFinite) || width <= 0 || height <= 0) return false
  root.setAttribute('width', String(Math.ceil(width))); root.setAttribute('height', String(Math.ceil(height)))
  // The editor's preview keeps a readable scale and scrolls instead (drawing.css :host([data-zoomed])).
  ;(root as unknown as SVGSVGElement).style?.setProperty('--md-natural-width', `${Math.ceil(width)}px`)
  ;(root as unknown as SVGSVGElement).style?.removeProperty('max-width')
  return true
}

// HTML, not XML: Mermaid serializes its SVG as HTML (`&nbsp;` in a label, `xlink:href` without its declaration), which XML refuses.
function parse(svg: string, view: Window & typeof globalThis) {
  const root = new view.DOMParser().parseFromString(svg, 'text/html').body.firstElementChild
  return root?.localName === 'svg' && root.namespaceURI === SVG ? root : undefined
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
  return doc.importNode(root, true) as unknown as SVGSVGElement
}
