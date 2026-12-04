// Mermaid's SVG as an inline drawing (docs/diagrams-5.4-analysis.md § 4.5): selectable labels, Ctrl+F, screen readers and
// sharp text. As an <img> nothing in it could run; as DOM it could, so the output passes an allowlist first even though
// Mermaid already renders with securityLevel 'strict' and without HTML labels. The drawing lives in a shadow root, so its
// <style> and the page's styles do not meet.

const SVG = 'http://www.w3.org/2000/svg', HTML = 'http://www.w3.org/1999/xhtml'
const svgElements = new Set(['svg', 'g', 'path', 'rect', 'circle', 'ellipse', 'line', 'polyline', 'polygon', 'text', 'tspan', 'textPath', 'style',
  'defs', 'marker', 'title', 'desc', 'clipPath', 'linearGradient', 'radialGradient', 'stop', 'use', 'symbol', 'pattern', 'mask', 'filter',
  'feDropShadow', 'feGaussianBlur', 'feOffset', 'feMerge', 'feMergeNode', 'feFlood', 'feComposite', 'feBlend', 'feColorMatrix', 'foreignObject'])
// Labels some diagram kinds still draw as HTML inside foreignObject; Mermaid has run them through DOMPurify already.
const htmlElements = new Set(['div', 'span', 'p', 'br', 'b', 'strong', 'i', 'em', 'code', 'small', 'sub', 'sup'])
const linkAttributes = new Set(['href', 'xlink:href'])

/** CSS without imports and without anything fetched from outside the drawing (`url(#marker)` stays). */
export const safeCss = (css: string) => css.replace(/@import[^;]*;?/gi, '').replace(/url\(\s*(['"]?)(?!#)[^)]*\)/gi, 'none').replace(/expression\s*\(/gi, '(')

function clean(element: Element): void {
  for (const child of [...element.children]) {
    const allowed = child.namespaceURI === SVG ? svgElements.has(child.localName) : child.namespaceURI === HTML && htmlElements.has(child.localName)
    if (!allowed) { child.remove(); continue }
    for (const attribute of [...child.attributes]) {
      const name = attribute.name.toLowerCase(), value = attribute.value
      if (name.startsWith('on') || /^\s*(?:javascript|vbscript|data):/i.test(value)
        || (linkAttributes.has(name) && !value.trim().startsWith('#'))) child.removeAttribute(attribute.name)
      else if (name === 'style') child.setAttribute('style', safeCss(value))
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
  ;(root as unknown as SVGSVGElement).style?.removeProperty('max-width')
  return true
}

const parse = (svg: string, view: Window & typeof globalThis) => {
  const parsed = new view.DOMParser().parseFromString(svg, 'image/svg+xml')
  const root = parsed.documentElement
  return root?.localName === 'svg' && root.namespaceURI === SVG && !parsed.getElementsByTagName('parsererror').length ? root : undefined
}

/** The SVG text with its natural size (kept for callers that need the serialized drawing). */
export function naturalSizeSvg(svg: string, view: (Window & typeof globalThis) | null): string {
  if (!view?.DOMParser || !view.XMLSerializer) return svg
  const root = parse(svg, view)
  if (!root || !naturalSize(root)) return svg
  return new view.XMLSerializer().serializeToString(root)
}

/** Mermaid's SVG as a node of `doc`: naturally sized and with nothing in it that runs or fetches. Undefined when it is no SVG. */
export function diagramDrawing(svg: string, doc: Document): SVGSVGElement | undefined {
  const view = doc.defaultView
  if (!view?.DOMParser) return undefined
  const root = parse(svg, view)
  if (!root) return undefined
  naturalSize(root)
  for (const attribute of [...root.attributes]) if (attribute.name.toLowerCase().startsWith('on')) root.removeAttribute(attribute.name)
  clean(root)
  return doc.importNode(root, true) as unknown as SVGSVGElement
}
