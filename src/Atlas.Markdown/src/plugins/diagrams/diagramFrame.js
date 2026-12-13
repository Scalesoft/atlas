// Runs inside the diagrams' render frame (frame.ts) before Mermaid's bundle, as a classic script: the frame has an opaque origin and a
// policy that fetches nothing, so Mermaid draws there without the page's DOM, styles, cookies or network, and the page hears from it
// only by postMessage. Plain JavaScript, emitted as its own file: a script in the srcdoc itself would need an inline-script exception.
(() => {
  const post = message => parent.postMessage(message, '*')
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
      const mermaid = window.mermaid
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
  // Mermaid's bundle runs after this script; the page hears whether it did.
  addEventListener('DOMContentLoaded', () => post({ type: window.mermaid ? 'diagram-frame-ready' : 'diagram-frame-missing' }))
})()
