// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest'
import mermaid from 'mermaid'
import { drawInFrame } from './frame'
import { describeParseError } from './problems'
import frameDocument from './diagramFrame.html?raw'

/** The frame document's one inline script, as the browser hashes it (the HTML parser reads a line break as \n). */
const frameScript = frameDocument.match(/<script>([\s\S]*)<\/script>/)![1]!.replace(/\r\n?/g, '\n')

const request = { id: 'md-diagram-1', source: 'flowchart LR\n A --> B', config: { theme: 'base' } }
/** The render frame of the document, answering as its scripts would: `answer` sees each request the page posts to it. */
function frameAnswers(answer: (data: Record<string, unknown>, reply: (message: unknown) => void) => void, { ready = true, alive = false, doc = document } = {}) {
  const posted: Record<string, unknown>[] = []
  const found = () => doc.querySelector<HTMLIFrameElement>('iframe.md-diagram-frame')
  return vi.waitFor(() => expect(found()).not.toBeNull()).then(() => {
    const frame = found()!, view = frame.contentWindow!
    const reply = (message: unknown) => doc.defaultView!.dispatchEvent(new MessageEvent('message', { data: message, source: view }))
    vi.spyOn(view, 'postMessage').mockImplementation(((data: Record<string, unknown>) => { posted.push(data); answer(data, reply) }) as typeof view.postMessage)
    if (alive) reply({ type: 'diagram-frame-alive' })
    else reply({ type: ready ? 'diagram-frame-ready' : 'diagram-frame-missing' })
    return { frame, posted, reply }
  })
}

/** The frame document's script in a stand-in realm: its parent receives what it posts and hands it Mermaid's bundle, which runs
 * from a blob: URL; `run(mermaid)` stands for that script having run. */
function frameRealm({ origin = 'null' } = {}) {
  const posted: Record<string, unknown>[] = [], listeners = new Set<(event: unknown) => void>()
  const parent = { postMessage: (message: Record<string, unknown>) => posted.push(structuredClone(message)) }
  const window: { mermaid?: unknown } = {}
  const blobs: Blob[] = []
  const url = { createObjectURL: (blob: Blob) => { blobs.push(blob); return `blob:frame/${blobs.length}` } }
  const send = (data: unknown) => [...listeners].forEach(listener => listener({ source: parent, data }))
  new Function('parent', 'window', 'addEventListener', 'removeEventListener', 'document', 'FontFace', 'URL', 'origin', frameScript)(parent, window,
    (_type: string, listener: (event: unknown) => void) => listeners.add(listener), (_type: string, listener: (event: unknown) => void) => listeners.delete(listener), document, class {}, url, origin)
  const run = async (mermaid: unknown) => {
    send({ type: 'diagram-frame-code', code: new TextEncoder().encode('/* Mermaid */').buffer })
    const script = document.head.querySelector<HTMLScriptElement>('script[src="blob:frame/1"]')!
    window.mermaid = mermaid
    script.dispatchEvent(new Event('load'))
    await vi.waitFor(() => expect(posted).toEqual([{ type: 'diagram-frame-alive' }, { type: 'diagram-frame-ready' }]))
    return blobs[0]!
  }
  return { posted, send, run, blobs }
}

/** Mermaid's bundle as the page's HTTP cache answers it. */
const bundleBytes = () => vi.fn(async (_url: string) => new Response(new TextEncoder().encode('/* Mermaid */')))

afterEach(() => { document.body.replaceChildren(); document.head.replaceChildren(); vi.unstubAllGlobals(); vi.restoreAllMocks() })

describe('the diagrams\' render frame', () => {
  it('draws off the page: one sandboxed frame per document with an opaque origin, its own document and Mermaid from the page\'s cache', async () => {
    vi.stubGlobal('FontFace', class {})
    const fetched = bundleBytes()
    vi.stubGlobal('fetch', fetched)
    const drawn = drawInFrame(document, request, 'sans-serif')
    const { frame, posted, reply } = await frameAnswers((data, reply) => { if (data.type === 'diagram-frame-draw') reply({ type: 'diagram-frame-drawn', request: data.request, svg: '<svg/>' }) }, { ready: false, alive: true })
    // The page fetches Mermaid's bundle (its HTTP cache keeps it; the opaque frame's would not) and moves the bytes into the frame.
    await vi.waitFor(() => expect(posted).toEqual([{ type: 'diagram-frame-code', code: expect.any(ArrayBuffer) }]))
    expect(fetched).toHaveBeenCalledWith('/assets/mermaid-standalone.js')
    expect(new TextDecoder().decode(posted[0]!.code as ArrayBuffer)).toBe('/* Mermaid */')
    reply({ type: 'diagram-frame-ready' })
    await expect(drawn).resolves.toEqual({ svg: '<svg/>' })
    // allow-scripts alone: no allow-same-origin, so the browser may run it in a process of its own and it reaches nothing of the page.
    expect(frame.getAttribute('sandbox')).toBe('allow-scripts')
    expect(frame.getAttribute('aria-hidden')).toBe('true')
    // A document of its own, not a srcdoc that would inherit the page's policy.
    expect(frame.getAttribute('srcdoc')).toBeNull()
    expect(frame.src).toMatch(/\/diagramFrame\.html(?:\?|$)/)
    expect(posted.slice(1)).toEqual([expect.objectContaining({ type: 'diagram-frame-draw', id: 'md-diagram-1', source: request.source, config: request.config, fonts: [] })])
    // The next drawing goes to the same frame.
    const again = drawInFrame(document, { ...request, id: 'md-diagram-2' }, 'sans-serif')
    await vi.waitFor(() => expect(posted).toHaveLength(3))
    await expect(again).resolves.toEqual({ svg: '<svg/>' })
    expect(document.querySelectorAll('iframe')).toHaveLength(1)
  })

  it('waits for Mermaid as long as it takes once the frame said it runs, past the second of silence after its load', async () => {
    vi.stubGlobal('FontFace', class {})
    vi.stubGlobal('fetch', bundleBytes())
    const drawn = drawInFrame(document, { ...request, id: 'md-diagram-slow' }, 'sans-serif')
    await vi.waitFor(() => expect(document.querySelector('iframe.md-diagram-frame')).not.toBeNull())
    const frame = document.querySelector<HTMLIFrameElement>('iframe.md-diagram-frame')!, view = frame.contentWindow!
    const reply = (message: unknown) => window.dispatchEvent(new MessageEvent('message', { data: message, source: view }))
    vi.spyOn(view, 'postMessage').mockImplementation(((data: Record<string, unknown>) => { if (data.type === 'diagram-frame-draw') reply({ type: 'diagram-frame-drawn', request: data.request, svg: '<svg/>' }) }) as typeof view.postMessage)
    reply({ type: 'diagram-frame-alive' })
    frame.dispatchEvent(new Event('load'))
    // Mermaid still on its way after the frame's load.
    await new Promise(resolve => setTimeout(resolve, 1200))
    reply({ type: 'diagram-frame-ready' })
    await expect(drawn).resolves.toEqual({ svg: '<svg/>' })
  })

  it('lets one frame go when Mermaid\'s bundle could not be fetched, and makes a new one for the next drawing', async () => {
    vi.stubGlobal('FontFace', class {})
    vi.stubGlobal('fetch', vi.fn(async () => { throw new TypeError('offline') }))
    const lost = drawInFrame(document, request, 'sans-serif')
    await frameAnswers(() => {}, { alive: true })
    await expect(lost).resolves.toBeUndefined()
    expect(document.querySelector('iframe')).toBeNull()
    // Not the browser's failure: the page tries the frame again.
    vi.stubGlobal('fetch', bundleBytes())
    const drawn = drawInFrame(document, request, 'sans-serif')
    const { reply } = await frameAnswers((data, reply) => { if (data.type === 'diagram-frame-draw') reply({ type: 'diagram-frame-drawn', request: data.request, svg: '<svg/>' }) }, { alive: true })
    reply({ type: 'diagram-frame-ready' })
    await expect(drawn).resolves.toEqual({ svg: '<svg/>' })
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
    // The font once (Mermaid's bundle is the frame's other fetch).
    expect(fetched.mock.calls.map(([url]) => url).filter(url => url.includes('/fonts/'))).toEqual([new URL('/fonts/dm-sans.woff2', document.baseURI).href])
    expect(posted[0]!.fonts).toEqual([expect.objectContaining({ family: 'DM Sans', data: bytes, descriptors: expect.objectContaining({ weight: '100 1000', unicodeRange: expect.stringMatching(/^U\+0+-0*FF$/i) }) })])
  })

  it('runs only its own script, by its hash, and the Mermaid it is handed, from a blob: URL', async () => {
    const policy = frameDocument.match(/<meta http-equiv="Content-Security-Policy" content="([^"]+)">/)![1]!
    const digest = btoa(String.fromCharCode(...new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(frameScript)))))
    expect(policy).toBe(`default-src 'none'; script-src 'sha256-${digest}' blob:; style-src 'unsafe-inline'; base-uri 'none'; form-action 'none'`)
    const { run } = frameRealm()
    const blob = await run({})
    expect(blob.type).toBe('text/javascript')
    expect(await blob.text()).toBe('/* Mermaid */')
    // Served without its sandbox (a dev server, a static host) and framed by another site, it would have Atlas's own origin: there it
    // runs nothing it is handed and says nothing.
    const outside = frameRealm({ origin: 'https://atlas.example.test' })
    outside.send({ type: 'diagram-frame-code', code: new TextEncoder().encode('/* Mermaid */').buffer })
    expect(outside.blobs).toEqual([])
    expect(outside.posted).toEqual([])
  })

  it('carries Mermaid\'s own parser errors out of the frame with all describeParseError reads of them', async () => {
    // The frame's script in a stand-in realm: its parent receives what it posts, and the page's Mermaid parses (it lays nothing out).
    const { posted, send, run } = frameRealm()
    await run({ initialize() {}, render: () => Promise.reject(new Error('render')), parse: (text: string) => mermaid.parse(text) })
    // A Jison parser (flowchart: an unclosed node, a stray token) and a Langium one (pie).
    for (const source of ['flowchart LR\n  A[Start --> B', 'flowchart LR\n  A --> B\n  B --> ) C', 'pie\n  "a" : x']) {
      const cause = await mermaid.parse(source).then(() => undefined, (error: unknown) => error)
      expect(cause).toBeDefined()
      posted.length = 0
      send({ type: 'diagram-frame-draw', request: 1, id: 'x', source, config: {}, fonts: [] })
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
