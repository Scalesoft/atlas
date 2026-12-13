// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest'
import mermaid from 'mermaid'
import { drawInFrame } from './frame'
import { describeParseError } from './problems'
import frameScript from './diagramFrame.js?raw'

const request = { id: 'md-diagram-1', source: 'flowchart LR\n A --> B', config: { theme: 'base' } }
/** The render frame of the document, answering as its scripts would: `answer` sees each request the page posts to it. */
function frameAnswers(answer: (data: Record<string, unknown>, reply: (message: unknown) => void) => void, { ready = true, doc = document } = {}) {
  const posted: Record<string, unknown>[] = []
  const found = () => doc.querySelector<HTMLIFrameElement>('iframe.md-diagram-frame')
  return vi.waitFor(() => expect(found()).not.toBeNull()).then(() => {
    const frame = found()!, view = frame.contentWindow!
    const reply = (message: unknown) => doc.defaultView!.dispatchEvent(new MessageEvent('message', { data: message, source: view }))
    vi.spyOn(view, 'postMessage').mockImplementation(((data: Record<string, unknown>) => { posted.push(data); answer(data, reply) }) as typeof view.postMessage)
    reply({ type: ready ? 'diagram-frame-ready' : 'diagram-frame-missing' })
    return { frame, posted, reply }
  })
}

afterEach(() => { document.body.replaceChildren(); document.head.replaceChildren(); vi.unstubAllGlobals(); vi.restoreAllMocks() })

describe('the diagrams\' render frame', () => {
  it('draws off the page: one sandboxed frame per document with an opaque origin, Mermaid\'s own scripts and nothing it may fetch', async () => {
    vi.stubGlobal('FontFace', class {})
    const drawn = drawInFrame(document, request, 'sans-serif')
    const { frame, posted } = await frameAnswers((data, reply) => reply({ type: 'diagram-frame-drawn', request: data.request, svg: '<svg/>' }))
    await expect(drawn).resolves.toEqual({ svg: '<svg/>' })
    // allow-scripts alone: no allow-same-origin, so the browser may run it in a process of its own and it reaches nothing of the page.
    expect(frame.getAttribute('sandbox')).toBe('allow-scripts')
    expect(frame.getAttribute('aria-hidden')).toBe('true')
    expect(frame.srcdoc).toMatch(/<meta http-equiv="Content-Security-Policy" content="default-src 'none'; script-src \S+diagramFrame\S* \S+; style-src 'unsafe-inline'">/)
    expect(posted).toEqual([expect.objectContaining({ type: 'diagram-frame-draw', id: 'md-diagram-1', source: request.source, config: request.config, fonts: [] })])
    // The next drawing goes to the same frame.
    const again = drawInFrame(document, { ...request, id: 'md-diagram-2' }, 'sans-serif')
    await vi.waitFor(() => expect(posted).toHaveLength(2))
    await expect(again).resolves.toEqual({ svg: '<svg/>' })
    expect(document.querySelectorAll('iframe')).toHaveLength(1)
  })

  it('gives the parser\'s refusal back to be explained, and another failure as an error', async () => {
    vi.stubGlobal('FontFace', class {})
    const parseError = { name: 'Error', message: 'Parse error', hash: { token: 'PE', loc: { first_line: 2, last_line: 2 } } }
    const refused = drawInFrame(document, request, 'sans-serif')
    let failure: Record<string, unknown> = { parseError }
    await frameAnswers((data, reply) => reply({ type: 'diagram-frame-failed', request: data.request, ...failure }))
    await expect(refused).resolves.toEqual({ parseError })
    failure = { message: 'No layout' }
    await expect(drawInFrame(document, request, 'sans-serif')).rejects.toThrow('No layout')
  })

  it('carries the page\'s own faces of the drawing\'s font into the frame, which has none of the page\'s styles', async () => {
    vi.stubGlobal('FontFace', class {})
    const bytes = new Uint8Array([1, 2, 3]).buffer
    const fetched = vi.fn(async (_url: string) => new Response(bytes))
    vi.stubGlobal('fetch', fetched)
    const style = document.createElement('style')
    style.textContent = '@font-face { font-family: "DM Sans"; font-weight: 100 1000; src: url(/fonts/dm-sans.woff2) format("woff2"); unicode-range: U+0000-00FF; }'
      + '@font-face { font-family: Other; src: url(/fonts/other.woff2); }'
    document.head.append(style)
    const drawn = drawInFrame(document, request, '"DM Sans", system-ui, sans-serif')
    const { posted } = await frameAnswers((data, reply) => reply({ type: 'diagram-frame-drawn', request: data.request, svg: '<svg/>' }))
    await drawn
    expect(fetched).toHaveBeenCalledTimes(1)
    expect(fetched.mock.calls[0]![0]).toBe(new URL('/fonts/dm-sans.woff2', document.baseURI).href)
    expect(posted[0]!.fonts).toEqual([expect.objectContaining({ family: 'DM Sans', data: bytes, descriptors: expect.objectContaining({ weight: '100 1000', unicodeRange: expect.stringMatching(/^U\+0+-0*FF$/i) }) })])
  })

  it('carries Mermaid\'s own parser errors out of the frame with all describeParseError reads of them', async () => {
    // The frame's script in a stand-in realm: its parent receives what it posts, and the page's Mermaid parses (it lays nothing out).
    const posted: Record<string, unknown>[] = [], listeners: Record<string, (event: unknown) => void> = {}
    const parent = { postMessage: (message: Record<string, unknown>) => posted.push(structuredClone(message)) }
    const window = { mermaid: { initialize() {}, render: () => Promise.reject(new Error('render')), parse: (text: string) => mermaid.parse(text) } }
    new Function('parent', 'window', 'addEventListener', 'document', 'FontFace', frameScript)(parent, window, (type: string, listener: (event: unknown) => void) => { listeners[type] = listener }, document, class {})
    // A Jison parser (flowchart: an unclosed node, a stray token) and a Langium one (pie).
    for (const source of ['flowchart LR\n  A[Start --> B', 'flowchart LR\n  A --> B\n  B --> ) C', 'pie\n  "a" : x']) {
      const cause = await mermaid.parse(source).then(() => undefined, (error: unknown) => error)
      expect(cause).toBeDefined()
      posted.length = 0
      listeners.message!({ source: parent, data: { type: 'diagram-frame-draw', request: 1, id: 'x', source, config: {}, fonts: [] } })
      await vi.waitFor(() => expect(posted).toHaveLength(1))
      expect(posted[0]).toMatchObject({ type: 'diagram-frame-failed', request: 1 })
      expect(describeParseError(posted[0]!.parseError, source)).toEqual(describeParseError(cause, source))
    }
  })

  it('leaves the drawing to the page, without a frame, when a face of its font cannot be read', async () => {
    vi.stubGlobal('FontFace', class {})
    vi.stubGlobal('fetch', vi.fn(async () => { throw new TypeError('blocked') }))
    const style = document.createElement('style')
    style.textContent = '@font-face { font-family: "DM Sans Variable"; src: url(/fonts/dm-sans-variable.woff2); }'
    document.head.append(style)
    await expect(drawInFrame(document, request, '"DM Sans Variable", sans-serif')).resolves.toBeUndefined()
    // Mermaid is not even loaded into a frame the page could not use (print fetches nothing).
    expect(document.querySelector('iframe')).toBeNull()
  })
  it('leaves the drawing to the page, for good, when the frame cannot load a face of the font', async () => {
    // A document of its own (a same-origin frame of the test page): the refusal is remembered per document.
    const host = document.createElement('iframe'); document.body.append(host)
    const doc = host.contentDocument!
    Object.assign(host.contentWindow!, { FontFace: class {} })
    const drawn = drawInFrame(doc, request, 'sans-serif')
    await frameAnswers((data, reply) => reply({ type: 'diagram-frame-unusable', request: data.request }), { doc })
    await expect(drawn).resolves.toBeUndefined()
    expect(doc.querySelector('iframe')).toBeNull()
    await expect(drawInFrame(doc, request, 'sans-serif')).resolves.toBeUndefined()
  })

  it('leaves the drawing to the page where the frame cannot draw: no FontFace, a frame whose scripts did not run, a font it cannot have', async () => {
    expect(await drawInFrame(document, request, 'sans-serif')).toBeUndefined()
    expect(document.querySelector('iframe')).toBeNull()
    vi.stubGlobal('FontFace', class {})
    const missing = drawInFrame(document, request, 'sans-serif')
    await frameAnswers(() => {}, { ready: false })
    await expect(missing).resolves.toBeUndefined()
    // A browser that said no once is not asked again on this page (so this test goes last: the document is the same for the file).
    await expect(drawInFrame(document, request, 'sans-serif')).resolves.toBeUndefined()
    expect(document.querySelector('iframe')).toBeNull()
  })

})
