// @vitest-environment jsdom
import { describe, expect, it } from 'vitest'
import { boxRadius, diagramDrawing, safeCss, themeCss } from './drawing'
import drawingStyles from './drawing.css?raw'
import { drawingLine } from './runtime'
import styles from './style.css?raw'

describe('inline diagram drawing', () => {
  it('keeps what Mermaid draws and drops anything that runs or fetches', () => {
    const svg = `<svg xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink" viewBox="0 0 120.5 40" width="100%" onload="alert(1)">
      <style>@import url(https://evil.example.test/x.css); #a { fill: url(#grad); background: url(https://evil.example.test/p.png) }</style>
      <script>alert(1)</script>
      <defs><marker id="arrow"><path d="M0 0"/></marker></defs>
      <a href="https://evil.example.test"><g class="node" data-id="L"><text>link</text></g></a>
      <g class="node" data-id="A" onclick="alert(1)" style="fill: url(https://evil.example.test/t)"><rect/><text>A</text></g>
      <use href="#arrow"/><use xlink:href="https://evil.example.test/s.svg#x"/>
      <foreignObject><div xmlns="http://www.w3.org/1999/xhtml"><span>label</span><iframe src="https://evil.example.test"></iframe></div></foreignObject>
      <image href="https://evil.example.test/i.png"/>
      <rect fill="u\\72l(https://evil.example.test/d.png)"/>
      <rect style="background:url(https://evil.example.test/eof.png"/>
      <style>:host { position: fixed }</style>
    </svg>`
    const drawing = diagramDrawing(svg, document)!
    const html = drawing.outerHTML
    expect([drawing.getAttribute('width'), drawing.getAttribute('height')]).toEqual(['121', '40'])
    expect(html).not.toMatch(/script|onload|onclick|iframe|href="http|<image|evil\.example/)
    // A linked node stays drawn, without its link.
    expect(drawing.querySelector('a [data-id=L]')?.textContent).toBe('link')
    expect(html).toContain('url(#grad)')
    // A rule for the drawing's host matches nothing.
    expect(html).not.toMatch(/:host/)
    expect(drawing.querySelector('use')?.getAttribute('href')).toBe('#arrow')
    expect(drawing.querySelector('foreignObject span')?.textContent).toBe('label')
    expect(drawing.querySelector('[data-id=A] text')?.textContent).toBe('A')
    expect(drawing.ownerDocument).toBe(document)
    expect(diagramDrawing('<html>no</html>', document)).toBeUndefined()
  })

  // A line focused from the keyboard wears a ring with a gap (as a board connector does, BoardEdge.vue), not a tint: the line's wide hit stroke
  // is drawn 11 px wide in the accent and a filter cuts its middle out, so what is left is a rim of 2 px and the line shows through the gap.
  it('carries the filter that cuts a focused line\'s ring out of its hit stroke, over the whole drawing, and the stylesheet uses it', () => {
    const drawing = diagramDrawing('<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 300 80"><g class="edgePaths"><path d="M0 40L300 40"/></g></svg>', document)!
    const filter = drawing.querySelector('filter#md-edge-ring')!
    expect(filter.getAttribute('filterUnits')).toBe('userSpaceOnUse')
    // A horizontal line has a bounding box of no height: the region is the drawing's, with room around it.
    expect(['x', 'y', 'width', 'height'].map(name => Number(filter.getAttribute(name)))).toEqual([-20, -20, 340, 120])
    expect(filter.getAttribute('color-interpolation-filters')).toBe('sRGB')
    expect(filter.querySelector('feMorphology')?.getAttribute('operator')).toBe('erode')
    expect(filter.querySelector('feMorphology')?.getAttribute('radius')).toBe('2')
    expect(filter.querySelector('feComposite')?.getAttribute('operator')).toBe('out')
    const rule = drawingStyles.match(/\.md-edge-hit:focus-visible\s*\{([^}]*)\}/)![1]!
    expect(rule).toContain('filter: url(#md-edge-ring)')
    expect(rule).toMatch(/stroke:\s*var\(--accent/)
    expect(rule).toContain('stroke-width: 11px')
  })

  // Fitted to the column and to 640 px of height, a flow of 400 steps (12 000 × 400 px) became a 30 px hairline on the page and a tall one a
  // 19 px wide strip. On the page a drawing never goes below half its natural size; past that its block scrolls from its top and left.
  it('keeps a large drawing on the page at a readable scale in a block that scrolls', () => {
    const drawing = diagramDrawing('<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 12000 400"><text>A</text></svg>', document)!
    expect([drawing.hasAttribute('data-natural'), drawing.style.getPropertyValue('--md-natural-width'), drawing.style.getPropertyValue('--md-natural-ratio')]).toEqual([true, '12000px', '30'])
    const rule = (selector: string) => drawingStyles.match(new RegExp(`${selector.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\s*\\{([^}]*)\\}`))?.[1] ?? ''
    expect(rule(':host(:not([data-zoomed])) .stage > svg[data-natural]')).toMatch(/width:\s*clamp\(calc\(var\(--md-natural-width\) \* \.5\), min\(100%, calc\(640px \* var\(--md-natural-ratio\)\)\), var\(--md-natural-width\)\)/)
    expect(rule(':host(:not([data-zoomed])) .stage')).toMatch(/max-height:\s*640px;\s*overflow:\s*auto;\s*justify-content:\s*safe center;\s*align-items:\s*flex-start/)
  })

  // A drawing taller than the editor's preview (a flowchart of 400 nodes is 33 000 px) centred in it overflowed upwards, where no scroll
  // reaches: the preview opened on an empty area and the top of the drawing could never be seen. Centred only while it fits (`safe`).
  it('centres a drawing in the editor\'s preview only while it fits, so a larger one scrolls from its top and left', () => {
    const rule = (css: string, selector: string) => css.match(new RegExp(`${selector.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\s*\\{([^}]*)\\}`))?.[1] ?? ''
    expect(rule(styles, '.md-diagram-editor-preview > .md-diagram-visual')).toMatch(/align-items:\s*safe center;.*justify-content:\s*safe center/)
    expect(rule(drawingStyles, ':host([data-zoomed]) .stage')).not.toMatch(/align-items:\s*center/)
    expect(drawingStyles).toMatch(/:host\(\[data-zoomed\]\) \.stage \{[^}]*align-items:\s*safe center/)
  })

  // The handles' bars draw their icons as svg in the same shadow root: a bare `svg` rule of the drawing sized them too, and zoomed in the
  // editor (`--md-natural-width` is the drawing's own) every icon of a selected node's bar was 0 px wide, an empty bar.
  it('sizes only the stage\'s own drawing, never the icons of the handles\' bars', () => {
    const selectors = [...drawingStyles.replace(/\/\*[\s\S]*?\*\//g, '').matchAll(/([^{}]+)\{/g)].flatMap(match => match[1]!.split(','))
    const bare = selectors.map(selector => selector.trim()).filter(selector => /(^|[\s>(])svg\b/.test(selector) && !/\.stage(\[[^\]]*\])*\s*>\s*svg/.test(selector))
    expect(bare).toEqual([])
  })

  it('cleans CSS of imports, outside URLs, escapes that spell them and image functions', () => {
    expect(safeCss('@import "x.css"; a { fill: url( "https://x" ); stroke: url(#m) }')).toBe(' a { fill: none; stroke: url(#m) }')
    expect(safeCss('fill:u\\72l(https://e.test/x.svg#x); mask:image-set("https://e.test/m.png" 1x)')).not.toMatch(/e\.test["')]|url\(h|image-set/)
  })

  it('removes the CSS functions in an order no later step can rebuild an earlier one from', () => {
    for (const css of ['urlimage(https://e.test/a.png)', 'urlexpression(https://e.test/a)', 'url-webkit-image-set(https://e.test/a)', 'imageexpression("https://e.test/x" 1x)'])
      expect(safeCss(css)).not.toMatch(/(?:url|image)\(/)
  })

  it('reads the HTML Mermaid serializes: a non-breaking space and an undeclared xlink prefix', () => {
    const drawing = diagramDrawing('<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 10 10"><a xlink:href="#n"><text>Jan&nbsp;Novák</text></a></svg>', document)
    expect(drawing?.textContent).toBe('Jan Novák')
  })

  describe('the boxes of every kind look alike', () => {
    // What Mermaid 12.3 writes for a class box and an entity: rough.js at roughness 0, a fill path of four corners and a stroke path that goes over them twice.
    const rough = (corners: string, fill = '#e3f4f7') => `<path d="${corners}" stroke="none" stroke-width="0" fill="${fill}"/><path d="M-40 -20 C-10 -20, 10 -20, 40 -20 M40 -20 C40 0, 40 0, 40 20" stroke="#3f7e8b" stroke-width="1.3" fill="none"/>`
    const box = 'M-40 -20 L40 -20 L40 20 L-40 20'
    const draw = (nodes: string) => diagramDrawing(`<svg xmlns="http://www.w3.org/2000/svg" id="md-diagram-7" viewBox="0 0 100 100"><g class="nodes">${nodes}</g></svg>`, document)!

    it('turns the rough box of a class into the rect a flowchart node is, with the corner every kind has, and leaves its dividers alone', () => {
      const drawing = draw(`<g class="node default" id="c"><g class="basic label-container outer-path">${rough(box)}</g><g class="divider"><path d="M-40 0 L40 0"/></g></g>`)
      const rect = drawing.querySelector('g.node > rect.basic.label-container')!
      expect(['x', 'y', 'width', 'height', 'rx', 'ry'].map(name => rect.getAttribute(name))).toEqual(['-40', '-20', '80', '40', String(boxRadius), String(boxRadius)])
      expect([drawing.querySelector('.outer-path'), drawing.querySelectorAll('g.divider').length, drawing.querySelector('clipPath')]).toEqual([null, 1, null])
    })

    it('rounds an entity too and clips its rows, not its dividers, to the rounded box, so that no square corner shows', () => {
      const drawing = draw(`<g class="node default" id="e"><g class="outer-path">${rough(box)}</g><g class="row-rect-odd">${rough('M-40 0 L40 0 L40 20 L-40 20')}</g><g class="row-rect-even">${rough('M-40 -10 L40 -10 L40 0 L-40 0')}</g><g class="divider">${rough('M0 -20 L1 -20 L1 20 L0 20')}</g></g>`)
      const clip = drawing.querySelector('clipPath')!, rect = drawing.querySelector('g.node > rect.basic.label-container')!
      expect([rect.getAttribute('width'), clip.querySelector('rect')?.getAttribute('rx'), clip.querySelector('rect')?.getAttribute('width')]).toEqual(['80', String(boxRadius), '80'])
      expect([...drawing.querySelectorAll('.row-rect-odd, .row-rect-even')].map(row => row.getAttribute('clip-path'))).toEqual([`url(#${clip.id})`, `url(#${clip.id})`])
      expect(drawing.querySelector('.divider')?.hasAttribute('clip-path')).toBe(false)
      expect(drawing.querySelector(`#${clip.id}`)).toBe(clip)
    })

    it('leaves what is not a plain rectangle as Mermaid drew it: a hand-drawn box, a hexagon, a slanted box and the circle of a state', () => {
      for (const outline of [
        'M-40 -20 C-10 -20, 10 -20, 40 -20 C40 0, 40 0, 40 20 C0 20, 0 20, -40 20',
        // A curve whose eight numbers are the corners of a rectangle, still a curve.
        'M-40 -20 C40 -20, 40 20, -40 20',
        'M-40 0 L-20 -20 L20 -20 L40 0 L20 20 L-20 20',
        'M-40 -20 L40 -10 L40 20 L-40 10',
        'M-10 0 A10 10 0 1 0 10 0 A10 10 0 1 0 -10 0',
      ]) {
        const drawing = draw(`<g class="node"><g class="outer-path">${rough(outline)}</g></g>`)
        expect([drawing.querySelectorAll('g.node > g.outer-path').length, drawing.querySelector('g.node > rect')]).toEqual([1, null])
      }
    })

    it('touches only the boxes of a node', () => {
      const drawing = draw(`<g class="cluster"><g class="outer-path">${rough(box)}</g></g>`)
      expect([drawing.querySelectorAll('g.outer-path').length, drawing.querySelector('rect')]).toEqual([1, null])
    })

    it('says the look once more after Mermaid\'s own stylesheets, with the colours of the theme', () => {
      const css = themeCss('#102030')
      expect(css).toContain(`.node rect.basic.label-container { rx: ${boxRadius}; ry: ${boxRadius}; }`)
      expect(css).toContain('.edgeLabel rect.background { fill: #102030; opacity: .5; }')
      expect(css).toContain('[id*="_er-"] circle { fill: #102030; }')
      expect(css).toContain('.node .label-group .label { font-weight: 600 !important; }')
    })
  })

  it('finds the line of what was clicked in any kind of diagram', () => {
    expect(drawingLine('flowchart LR\n  A[Start] --> B\n  B --> C', ['L_B_C_0'])).toBe(3)
    expect(drawingLine('sequenceDiagram\n  Klient->>Server: Požadavek\n  Server-->>Klient: Odpověď', ['Odpověď'])).toBe(3)
    expect(drawingLine('stateDiagram-v2\n  [*] --> Navrh\n  Navrh --> Hotovo', ['Hotovo'])).toBe(3)
    expect(drawingLine('pie\n  "a" : 1', ['nothing'])).toBeUndefined()
  })
})
