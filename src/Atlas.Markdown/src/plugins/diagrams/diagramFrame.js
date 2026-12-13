// Runs inside the diagrams' render frame (frame.ts) before Mermaid's bundle, as a classic script: the frame has an opaque origin and a
// policy that fetches nothing, so Mermaid draws there without the page's DOM, styles, cookies or network, and the page hears from it
// only by postMessage. Plain JavaScript, emitted as its own file: a script in the srcdoc itself would need an inline-script exception.
(() => {
  const post = message => parent.postMessage(message, '*')
  // At once: the page knows the frame runs scripts, however long Mermaid then takes to come.
  post({ type: 'diagram-frame-alive' })
  const fonts = new Set()
  // What describeParseError (problems.ts) reads of the parser's error: an Error and Langium's tokens do not cross postMessage whole.
  const token = item => item && { image: item.image, startLine: item.startLine }
  const langium = list => Array.isArray(list) ? list.map(item => ({ line: item.line, column: item.column, message: item.message, token: token(item.token) })) : undefined
  const described = cause => JSON.parse(JSON.stringify({
    name: cause && cause.name, message: cause && cause.message,
    hash: cause && cause.hash && { token: cause.hash.token, text: cause.hash.text, expected: cause.hash.expected, loc: cause.hash.loc },
    result: cause && cause.result && { lexerErrors: langium(cause.result.lexerErrors), parserErrors: langium(cause.result.parserErrors) },
  }))
  async function draw({ request, id, source, config, fonts: faces }) {
    // The page's scratch element, the same way: what Mermaid measures in it measures alike.
    const scratch = document.createElement('div')
    scratch.style.cssText = 'position:fixed;left:-100000px;top:0;visibility:hidden;pointer-events:none'
    document.body.append(scratch)
    try {
      try {
        for (const face of faces) {
          if (fonts.has(face.key)) continue
          const font = new FontFace(face.family, face.data, face.descriptors)
          document.fonts.add(await font.load())
          fonts.add(face.key)
        }
      } catch {
        // Bytes that are no font this browser reads: text would measure in another font, so the page draws instead.
        post({ type: 'diagram-frame-unusable', request }); return
      }
      const mermaid = await ready
      mermaid.initialize(config)
      try {
        const { svg } = await mermaid.render(id, source, scratch)
        post({ type: 'diagram-frame-drawn', request, svg })
      } catch (failure) {
        // The parser's error, asked only once drawing failed (render parses the source itself).
        try { await mermaid.parse(source) } catch (cause) { post({ type: 'diagram-frame-failed', request, parseError: described(cause) }); return }
        throw failure
      }
    } catch (failure) {
      post({ type: 'diagram-frame-failed', request, message: failure && failure.message ? String(failure.message) : String(failure) })
    } finally { scratch.remove() }
  }
  // One drawing at a time: Mermaid's configuration is global.
  let turn = Promise.resolve()
  addEventListener('message', event => {
    const data = event.source === parent ? event.data : undefined
    if (data && data.type === 'diagram-frame-draw') turn = turn.then(() => draw(data))
  })
  // Mermaid: the host's own chunks through its module (frameMermaid.ts), else, where the server does not let this opaque origin read
  // a module (CORS), Mermaid's one-file browser bundle as a classic script. The page hears whether either came.
  const own = document.currentScript
  const load = (src, module) => new Promise((done, failed) => {
    const script = document.createElement('script')
    if (module) script.type = 'module'
    script.src = src; script.onload = done; script.onerror = failed
    document.head.append(script)
  })
  // The frame takes no stylesheet (its policy refuses them, and Mermaid's text measures only in the font the page sent). A bundler's
  // preload of one with Mermaid's chunks (Vite's, for the host's shared CSS) is answered as loaded without fetching it; refused, it
  // failed the import and left the frame to the one-file bundle.
  const head = document.head, append = head.appendChild.bind(head)
  head.appendChild = node => {
    if (node.localName !== 'link' || node.rel !== 'stylesheet') return append(node)
    setTimeout(() => node.dispatchEvent(new Event('load')))
    return node
  }
  const frame = window.mdDiagramFrame = {}
  const ready = (own.dataset.module ? load(own.dataset.module, true).then(() => frame.load()) : Promise.reject(new Error('No module')))
    .catch(() => load(own.dataset.bundle, false).then(() => window.mermaid))
  ready.then(mermaid => post({ type: mermaid ? 'diagram-frame-ready' : 'diagram-frame-missing' }), () => post({ type: 'diagram-frame-missing' }))
})()
