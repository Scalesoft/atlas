// Mermaid's render phase in a frame of its own. In the page Mermaid held the main thread for seconds on a large diagram (layout, and
// a forced layout of the whole page at each of its thousands of text and box reads), and it rendered the author's CSS in the page's
// document before the drawing was cleaned (drawing.ts). The frame has an opaque origin (sandbox without allow-same-origin): Chrome and
// Edge run it in a process of its own, so typing, scrolling and gestures go on while it draws (Firefox and Safari keep it in the
// page's: there it isolates, but the page waits as before); its own policy lets it fetch nothing but scripts of the folders its
// own come from, so the author's CSS reaches no server. Its document has none of the page's styles: the faces of the drawing's
// font come in as bytes, so text measures as it would in the page. Where the frame cannot draw (no FontFace, a browser that runs no
// script in a sandboxed frame, a face it cannot read) the page draws as before (runtime.ts).
// Mermaid comes into it as the host's own lazy chunks (frameMermaid.ts), the ones the page would load: a flowchart about 220 KiB
// brotli, against 1.16 MB of Mermaid's one-file bundle. Chrome keeps no HTTP cache for an opaque origin, so a page that draws a
// diagram downloads them again (measured: one request a page load for an immutable script). A server that does not let the opaque
// origin read them (CORS) gets the one-file bundle instead; an editor served from its sources by Vite (import.meta.env.DEV) takes the
// bundle at once, since Vite refuses CORS to an opaque origin and the failed module would be a console error at every page.
import frameScriptUrl from './diagramFrame.js?url&no-inline'
import mermaidBundleUrl from './mermaid-standalone?url'

export interface DiagramRequest { id: string; source: string; config: object }
/** A drawing, or the parser's refusal of the source to explain (problems.ts describeParseError). Any other failure throws. */
export type DiagramResult = { svg: string } | { parseError: unknown }
interface FontSource { key: string; family: string; data: ArrayBuffer; descriptors: FontFaceDescriptors }
/** `done(undefined)`: the frame cannot draw (a face of the font it could not load), the page draws instead. */
interface RenderFrame { frame: HTMLIFrameElement; ready: Promise<boolean>; pending: Map<number, { done: (result: DiagramResult | undefined) => void; failed: (cause: Error) => void }>; close: () => void }

/** After the frame has loaded its own script has run, and said so at once: silence for this long means it never will. Loading
 * Mermaid may take longer (the module's chunks come after the frame's load); ANSWER_MS bounds that. */
const SILENCE_MS = 1000
/** A frame that never says it is ready (taken out before it loaded), a drawing it never answers (its process ended) or a face that never
 * arrives fails instead of holding every later drawing of the page back. */
const ANSWER_MS = 60_000
const frames = new WeakMap<Document, RenderFrame | false>()
let nextRequest = 0

const attribute = (value: string) => value.replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;')

let moduleUrl: Promise<string> | undefined
/** The URL of the chunk that hands the frame the host's Mermaid: the page loads it once (a few lines) to learn where it is. */
const frameModuleUrl = () => moduleUrl ??= import.meta.env.DEV ? Promise.resolve('') : import('./frameMermaid').then(module => module.frameMermaidUrl,
  // Not loaded (a network blip): this frame takes the bundle, the next one asks again.
  () => { moduleUrl = undefined; return '' })

function openFrame(doc: Document, view: Window, mermaidModuleUrl: string): RenderFrame {
  const frame = doc.createElement('iframe'); frame.className = 'md-diagram-frame'
  frame.setAttribute('sandbox', 'allow-scripts'); frame.setAttribute('aria-hidden', 'true'); frame.tabIndex = -1
  // Laid out (Mermaid measures text in it), never seen.
  frame.style.cssText = 'position:fixed;left:-100000px;top:0;width:1000px;height:1000px;border:0;visibility:hidden;pointer-events:none'
  // The frame's script is a file (the host's CSP has no inline-script exception); it loads the module or the bundle it is given.
  const [script, module, bundle] = [frameScriptUrl, mermaidModuleUrl, mermaidBundleUrl].map(url => url ? new URL(url, doc.baseURI) : undefined)
  // Scripts of the folders these come from (Mermaid's chunks lie beside the module), a folder of a policy without a query.
  const folders = [...new Set([script, module, bundle].filter(url => !!url).map(url => url.origin + url.pathname.replace(/[^/]*$/, '')))]
  frame.srcdoc = '<!doctype html><html><head><meta charset="utf-8">'
    + `<meta http-equiv="Content-Security-Policy" content="${attribute(`default-src 'none'; script-src ${folders.join(' ')}; style-src 'unsafe-inline'`)}">`
    + `</head><body><script src="${attribute(script!.href)}" data-module="${attribute(module?.href ?? '')}" data-bundle="${attribute(bundle!.href)}"></script></body></html>`
  const pending: RenderFrame['pending'] = new Map()
  let said: (ready: boolean) => void = () => {}, alive = false
  const ready = new Promise<boolean>(resolve => { said = resolve })
  const onMessage = (event: MessageEvent) => {
    if (event.source !== frame.contentWindow || !frame.contentWindow) return
    const message = event.data as { type?: string; request?: number; svg?: unknown; parseError?: unknown; message?: unknown } | null
    if (message?.type === 'diagram-frame-alive') { alive = true; return }
    if (message?.type === 'diagram-frame-ready' || message?.type === 'diagram-frame-missing') { said(message.type === 'diagram-frame-ready'); return }
    const waiting = typeof message?.request === 'number' ? pending.get(message.request) : undefined
    if (!waiting) return
    pending.delete(message!.request!)
    if (message!.type === 'diagram-frame-drawn' && typeof message!.svg === 'string') waiting.done({ svg: message!.svg })
    else if (message!.type === 'diagram-frame-unusable') waiting.done(undefined)
    else if (message!.parseError !== undefined) waiting.done({ parseError: message!.parseError })
    else waiting.failed(new Error(String(message!.message ?? 'Mermaid')))
  }
  view.addEventListener('message', onMessage)
  frame.addEventListener('load', () => view.setTimeout(() => { if (!alive) said(false) }, SILENCE_MS), { once: true })
  view.setTimeout(() => said(false), ANSWER_MS)
  doc.body.append(frame)
  return { frame, ready, pending, close: () => { view.removeEventListener('message', onMessage); frame.remove(); said(false) } }
}

const fontBytes = new Map<string, Promise<ArrayBuffer>>()
const unquote = (name: string) => name.trim().replace(/^(['"])(.*)\1$/, '$2').toLowerCase()
/** The faces found for a font in a document, until its stylesheets change: walking every rule of a page for each of twenty drawings of a
 * board took 16 ms a drawing at 4x CPU. */
const foundFonts = new WeakMap<Document, { key: string; fonts: Promise<FontSource[] | undefined> }>()

function pageFonts(doc: Document, fontFamily: string): Promise<FontSource[] | undefined> {
  const key = `${fontFamily}|${doc.styleSheets.length}`, found = foundFonts.get(doc)
  if (found?.key === key) return found.fonts
  const fonts = readPageFonts(doc, fontFamily)
  foundFonts.set(doc, { key, fonts })
  // A face that could not be read is asked again next time (a network that came back).
  void fonts.then(result => { if (!result && foundFonts.get(doc)?.fonts === fonts) foundFonts.delete(doc) })
  return fonts
}

/** The page's @font-face rules of the families in `fontFamily`, read as bytes; undefined when one of them cannot be read. */
async function readPageFonts(doc: Document, fontFamily: string): Promise<FontSource[] | undefined> {
  const families = new Set(fontFamily.split(',').map(unquote))
  const rules: CSSFontFaceRule[] = []
  const collect = (list: CSSRuleList | undefined) => {
    for (const rule of Array.from(list ?? [])) {
      // 5: CSSRule.FONT_FACE_RULE; a face may sit in @media, @supports or @layer.
      if (rule.type === 5) rules.push(rule as CSSFontFaceRule)
      else if ('cssRules' in rule) collect((rule as CSSGroupingRule).cssRules)
    }
  }
  // A stylesheet of another origin keeps its rules to itself (cssRules throws): its faces cannot be carried over.
  for (const sheet of Array.from(doc.styleSheets)) { try { collect(sheet.cssRules) } catch { /* not readable */ } }
  const faces = rules.filter(rule => families.has(unquote(rule.style.getPropertyValue('font-family'))))
  try {
    return await Promise.all(faces.map(async rule => {
      const style = rule.style
      const src = style.getPropertyValue('src').match(/url\(\s*(['"]?)(.*?)\1\s*\)/)?.[2]
      if (!src) throw new Error('A face without a url()')
      const url = new URL(src, rule.parentStyleSheet?.href ?? doc.baseURI).href
      let bytes = fontBytes.get(url)
      if (!bytes) fontBytes.set(url, bytes = fetch(url, { cache: 'force-cache', signal: AbortSignal.timeout(ANSWER_MS) }).then(response => { if (!response.ok) throw new Error(url); return response.arrayBuffer() }))
      bytes.catch(() => fontBytes.delete(url))
      const descriptors: FontFaceDescriptors = {}
      for (const [property, name] of [['font-weight', 'weight'], ['font-style', 'style'], ['font-stretch', 'stretch'], ['unicode-range', 'unicodeRange']] as const) {
        const value = style.getPropertyValue(property).trim()
        if (value) descriptors[name] = value
      }
      return { key: `${url}|${JSON.stringify(descriptors)}`, family: style.getPropertyValue('font-family').trim().replace(/^(['"])(.*)\1$/, '$2'), data: await bytes, descriptors }
    }))
  } catch { return undefined }
}

/**
 * Draws in the document's render frame; undefined when the frame cannot draw and the page has to. The frame is made on the first
 * drawing and stays for the page; Mermaid's bundle loads into it then.
 */
export async function drawInFrame(doc: Document, request: DiagramRequest, fontFamily: string): Promise<DiagramResult | undefined> {
  const view = doc.defaultView as (Window & typeof globalThis) | null
  if (!view || typeof (view as { FontFace?: unknown }).FontFace !== 'function' || !doc.body || frames.get(doc) === false) return undefined
  // The faces first: a page that cannot read them (print, which fetches nothing) never loads Mermaid into a frame it cannot use.
  const [fonts, mermaidModuleUrl] = await Promise.all([pageFonts(doc, fontFamily), frameModuleUrl()])
  if (!fonts || frames.get(doc) === false) return undefined
  let render = frames.get(doc)
  // A frame taken out of the document (a host that replaced the body) is gone with its window.
  if (!render || !render.frame.isConnected) frames.set(doc, render = openFrame(doc, view, mermaidModuleUrl))
  // Silent scripts are this browser's for the page; a frame taken out meanwhile is only made again.
  const giveUp = () => { if (frames.get(doc) === render) frames.set(doc, false); render.close(); return undefined }
  if (!await render.ready) return render.frame.isConnected ? giveUp() : (render.close(), undefined)
  const target = render.frame.contentWindow
  if (!target) return undefined
  const number = ++nextRequest
  const answer = new Promise<DiagramResult | undefined>((done, failed) => {
    const timer = view.setTimeout(() => { render.pending.delete(number); render.close(); failed(new Error('Mermaid')) }, ANSWER_MS)
    render.pending.set(number, { done: result => { view.clearTimeout(timer); done(result) }, failed: cause => { view.clearTimeout(timer); failed(cause) } })
  })
  target.postMessage({ type: 'diagram-frame-draw', request: number, ...request, fonts }, '*')
  return await answer ?? giveUp()
}
