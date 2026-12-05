// @vitest-environment jsdom
import { describe, expect, it } from 'vitest'
import { diagramDrawing, safeCss } from './drawing'
import { drawingLine } from './runtime'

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

  it('finds the line of what was clicked in any kind of diagram', () => {
    expect(drawingLine('flowchart LR\n  A[Start] --> B\n  B --> C', ['L_B_C_0'])).toBe(3)
    expect(drawingLine('sequenceDiagram\n  Klient->>Server: Požadavek\n  Server-->>Klient: Odpověď', ['Odpověď'])).toBe(3)
    expect(drawingLine('stateDiagram-v2\n  [*] --> Navrh\n  Navrh --> Hotovo', ['Hotovo'])).toBe(3)
    expect(drawingLine('pie\n  "a" : 1', ['nothing'])).toBeUndefined()
  })
})
