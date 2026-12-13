// Mermaid's render phase in a frame of its own. In the page Mermaid held the main thread for seconds on a large diagram (layout, and
// a forced layout of the whole page at each of its thousands of text and box reads), and it rendered the author's CSS in the page's
// document before the drawing was cleaned (drawing.ts). The frame has an opaque origin (sandbox without allow-same-origin): Chrome and
// Edge run it in a process of its own, so typing, scrolling and gestures go on while it draws; its own policy lets it fetch nothing
// but its two scripts, so the author's CSS reaches no server. Its document has none of the page's styles: the faces of the drawing's
// font come in as bytes, so text measures as it would in the page. Where the frame cannot draw (no FontFace, a browser that runs no
// script in a sandboxed frame, a face it cannot read) the page draws as before (runtime.ts).
import frameScriptUrl from './diagramFrame.js?url&no-inline'
import mermaidBundleUrl from './mermaid-standalone?url'

export interface DiagramRequest { id: string; source: string; config: object }
/** A drawing, or the parser's refusal of the source to explain (problems.ts describeParseError). Any other failure throws. */
export type DiagramResult = { svg: string } | { parseError: unknown }
interface FontSource { key: string; family: string; data: ArrayBuffer; descriptors: FontFaceDescriptors }
/** `done(undefined)`: the frame cannot draw (a face of the font it could not load), the page draws instead. */
interface RenderFrame { frame: HTMLIFrameElement; ready: Promise<boolean>; pending: Map<number, { done: (result: DiagramResult | undefined) => void; failed: (cause: Error) => void }>; close: () => void }

/** After the frame has loaded its scripts have run: silence for this long means they never will. */
const SILENCE_MS = 1000
/** A frame that never says it is ready (taken out before it loaded), a drawing it never answers (its process ended) or a face that never
 * arrives fails instead of holding every later drawing of the page back. */
const ANSWER_MS = 60_000
const frames = new WeakMap<Document, RenderFrame | false>()
let nextRequest = 0

const attribute = (value: string) => value.replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;')

function openFrame(doc: Document, view: Window): RenderFrame {
  const frame = doc.createElement('iframe'); frame.className = 'md-diagram-frame'
  frame.setAttribute('sandbox', 'allow-scripts'); frame.setAttribute('aria-hidden', 'true'); frame.tabIndex = -1
  // Laid out (Mermaid measures text in it), never seen.
  frame.style.cssText = 'position:fixed;left:-100000px;top:0;width:1000px;height:1000px;border:0;visibility:hidden;pointer-events:none'
  // Both scripts are files (the host's CSP has no inline-script exception) and classic (a module would need CORS from the opaque origin).
  const scripts = [frameScriptUrl, mermaidBundleUrl].map(url => new URL(url, doc.baseURI))
  // A source of a policy is a URL without its query (a dev server's `?no-inline`).
  frame.srcdoc = '<!doctype html><html><head><meta charset="utf-8">'
    + `<meta http-equiv="Content-Security-Policy" content="${attribute(`default-src 'none'; script-src ${scripts.map(url => url.origin + url.pathname).join(' ')}; style-src 'unsafe-inline'`)}">`
    + `</head><body>${scripts.map(url => `<script src="${attribute(url.href)}"></script>`).join('')}</body></html>`
  const pending: RenderFrame['pending'] = new Map()
  let said: (ready: boolean) => void = () => {}
  const ready = new Promise<boolean>(resolve => { said = resolve })
  const onMessage = (event: MessageEvent) => {
    if (event.source !== frame.contentWindow || !frame.contentWindow) return
    const message = event.data as { type?: string; request?: number; svg?: unknown; parseError?: unknown; message?: unknown } | null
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
  frame.addEventListener('load', () => view.setTimeout(() => said(false), SILENCE_MS), { once: true })
  view.setTimeout(() => said(false), ANSWER_MS)
  doc.body.append(frame)
  return { frame, ready, pending, close: () => { view.removeEventListener('message', onMessage); frame.remove(); said(false) } }
}

const fontBytes = new Map<string, Promise<ArrayBuffer>>()
const unquote = (name: string) => name.trim().replace(/^(['"])(.*)\1$/, '$2').toLowerCase()

/** The page's @font-face rules of the families in `fontFamily`, read as bytes; undefined when one of them cannot be read. */
async function pageFonts(doc: Document, fontFamily: string): Promise<FontSource[] | undefined> {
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
  const fonts = await pageFonts(doc, fontFamily)
  if (!fonts || frames.get(doc) === false) return undefined
  let render = frames.get(doc)
  // A frame taken out of the document (a host that replaced the body) is gone with its window.
  if (!render || !render.frame.isConnected) frames.set(doc, render = openFrame(doc, view))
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
