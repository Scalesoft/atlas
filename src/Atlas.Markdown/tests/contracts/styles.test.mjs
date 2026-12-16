import assert from 'node:assert/strict'
import { test } from 'node:test'
import { readFileSync, readdirSync } from 'node:fs'
import { dirname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

// Computed styles are unreliable in the editor's jsdom/happy-dom unit-test environment (custom
// properties, `:where()` and `color-mix()` are not fully resolved there), so the one-focus-ring
// and host-font-inheritance guarantees from the 2026-09-07 UI unification plan are asserted here
// against the stylesheet text instead. This is intentionally narrower than a visual regression
// test — it does not replace the census/gallery screenshot review, only stops a second focus
// ring or a stray monospace declaration from creeping back into styles/*.css.

const packageRoot = resolve(dirname(fileURLToPath(import.meta.url)), '../..')
const stylesDir = resolve(packageRoot, 'src/styles')
const files = readdirSync(stylesDir).filter(name => name.endsWith('.css'))
const sheets = files.map(name => ({ name, text: readFileSync(resolve(stylesDir, name), 'utf8') }))

/** Splits a stylesheet into `{ selector, body }` rules, ignoring @-rules and nested `@media` bodies
 *  (a lightweight scan is enough here — we only need selector text and declaration text, not a
 *  full CSS AST). */
function rules(text) {
  const found = []
  const re = /([^{}]+)\{([^{}]*)\}/g
  let match
  while ((match = re.exec(text))) {
    const selector = match[1].trim()
    if (selector.startsWith('@') || selector.startsWith('from') || selector.startsWith('to') || /^\d+%$/.test(selector)) continue
    found.push({ selector, body: match[2] })
  }
  return found
}

// A size container has no width of its own: one-line text (`is-inline`, a title or a contact's name) made one collapsed to 0 px in a
// row sized by its content and broke into a letter per line.
test('only a document body is a size container, never one-line text', () => {
  const containers = sheets.flatMap(({ name, text }) => rules(text.replace(/\/\*[\s\S]*?\*\//g, ''))
    .filter(rule => /container(-type)?\s*:[^;]*inline-size/.test(rule.body)).map(rule => ({ name, selector: rule.selector })))
  const editorBody = containers.filter(({ selector }) => /\.editor-body/.test(selector))
  assert.ok(editorBody.length > 0, 'the document body is still a container')
  for (const { name, selector } of editorBody) assert.match(selector, /:not\(\.is-inline\)/, `${name}: ${selector}`)
})

test('exactly one :focus-visible rule sets outline, and it uses var(--focus-ring)', () => {
  const outlineRules = []
  for (const { name, text } of sheets) {
    for (const { selector, body } of rules(text)) {
      if (!selector.includes(':focus-visible')) continue
      if (!/(?<!-)\boutline\s*:/.test(body)) continue // ignore `outline-offset`-only or unrelated declarations
      outlineRules.push({ file: name, selector, body })
    }
  }
  assert.equal(outlineRules.length, 1,
    `Expected exactly one :focus-visible rule that sets outline, found ${outlineRules.length}:\n${outlineRules.map(r => `${r.file}: ${r.selector} { ${r.body.trim()} }`).join('\n')}`)
  assert.match(outlineRules[0].body, /outline\s*:\s*var\(--focus-ring\)/, 'The one focus-visible outline rule must use var(--focus-ring).')
})

test('no outline-offset other than var(--focus-offset)', () => {
  const offenders = []
  for (const { name, text } of sheets) {
    for (const { selector, body } of rules(text)) {
      const match = body.match(/outline-offset\s*:\s*([^;]+);?/)
      if (!match) continue
      // `var(--focus-offset)`, with or without a literal fallback for standalone (non-.md-editor) use.
      if (/^var\(--focus-offset(\s*,\s*[^)]+)?\)$/.test(match[1].trim())) continue
      offenders.push(`${name}: ${selector} { outline-offset: ${match[1].trim()} }`)
    }
  }
  assert.deepEqual(offenders, [])
})

test('no font-family with SFMono or a bare monospace fallback outside code/pre selectors', () => {
  const offenders = []
  for (const { name, text } of sheets) {
    for (const { selector, body } of rules(text)) {
      const declares = /font(-family)?\s*:[^;]*(SFMono|monospace)/i.test(body)
      if (!declares) continue
      const allowedSelector = /\b(code|pre)\b/.test(selector) || /md-source(-panel)?\s+textarea/.test(selector)
        || /collaboration-carets__label/.test(selector) // a decorative per-user cursor tag, not a control
        || /md-youtrack-issue-key|md-suggestion-list \.k\b/.test(selector) // an issue key and a shortcut read as code, like the action menu's keys
      if (!allowedSelector) offenders.push(`${name}: ${selector} { ${body.trim()} }`)
    }
  }
  assert.deepEqual(offenders, [])
})

test('no font shorthand uses a CSS-wide keyword as the family (the whole declaration would be dropped)', () => {
  // `font: 500 13px/1 inherit` is invalid: `inherit` cannot be the family in the shorthand, so
  // browsers discard the entire declaration and the control silently inherits body typography.
  const uiDir = resolve(packageRoot, 'src')
  const walk = dir => readdirSync(dir, { withFileTypes: true }).flatMap(entry => entry.isDirectory() ? walk(resolve(dir, entry.name)) : /\.(css|vue)$/.test(entry.name) ? [resolve(dir, entry.name)] : [])
  const offenders = []
  for (const file of walk(uiDir)) {
    const text = readFileSync(file, 'utf8')
    const re = /\bfont\s*:\s*([^;{}]+);/g
    let match
    while ((match = re.exec(text))) {
      const value = match[1].trim()
      if (/^(inherit|initial|unset|revert)$/.test(value)) continue // bare keyword is valid
      if (/\b(inherit|initial|unset|revert)\b/.test(value)) offenders.push(`${file.replace(packageRoot, '')}: font: ${value}`)
    }
  }
  assert.deepEqual(offenders, [])
})

test('MarkdownRenderer keeps the editor body in both variants, so content rules scoped to .editor-body apply', () => {
  const renderer = readFileSync(resolve(packageRoot, 'src/vue/MarkdownRenderer.vue'), 'utf8')
  const template = renderer.slice(renderer.indexOf('<template>'), renderer.indexOf('</template>'))
  assert.equal(template.match(/class="editor-body"/g)?.length, 2, 'plain and document variants each wrap .ProseMirror in .editor-body')
  // A child combinator on the renderer's ProseMirror would skip that body again.
  const offenders = sheets.flatMap(({ name, text }) => rules(text).filter(({ selector }) => /\.md-renderer\s*>\s*\.ProseMirror/.test(selector)).map(({ selector }) => `${name}: ${selector}`))
  assert.deepEqual(offenders, [])
})

test('every heading level H1-H6 has its own, strictly decreasing size in each editor and history variant', () => {
  const content = rules(sheets.find(({ name }) => name === 'content.css').text)
  const history = rules(sheets.find(({ name }) => name === 'history.css').text)
  const scopes = [[content, '.md-editor .editor-body'], [content, '.md-editor.paper .editor-body'], [content, '.md-editor.compact .editor-body'],
    [history, ':is(.md-document-history,.md-section-review) .md-renderer']]
  for (const [sheet, scope] of scopes) {
    const sizes = [1, 2, 3, 4, 5, 6].map(level => {
      // The last matching rule wins, as in the cascade (H4-H6 share a grouped rule and override its size).
      const size = sheet.filter(({ selector }) => selector === `${scope} h${level}` || (selector.startsWith(`${scope} :is(`) && selector.includes(`h${level}`)))
        .map(({ body }) => /font-size:\s*([\d.]+)px/.exec(body)?.[1]).filter(Boolean).at(-1)
      assert.ok(size, `${scope} h${level} has a font size`)
      return Number(size)
    })
    sizes.slice(1).forEach((size, index) => assert.ok(size < sizes[index], `${scope}: h${index + 2} (${size}px) is smaller than h${index + 1} (${sizes[index]}px)`))
  }
})

// ---- the interaction contract (AGENTS.md "Interaction, motion and layout"), read from the stylesheet text ----

/** Every stylesheet of the package, a `.vue` file by its `<style>` blocks: `{ name, text }`. */
const sourceDir = resolve(packageRoot, 'src')
const walkStyles = dir => readdirSync(dir, { withFileTypes: true }).flatMap(entry => entry.name === 'node_modules' ? [] : entry.isDirectory() ? walkStyles(resolve(dir, entry.name))
  : /\.css$/.test(entry.name) ? [resolve(dir, entry.name)] : /\.vue$/.test(entry.name) ? [resolve(dir, entry.name)] : [])
const allStyles = walkStyles(sourceDir).map(file => {
  const raw = readFileSync(file, 'utf8')
  const text = file.endsWith('.vue') ? [...raw.matchAll(/<style\b[^>]*>([\s\S]*?)<\/style>/g)].map(match => match[1]).join('\n') : raw
  return { name: file.slice(packageRoot.length + 1).replaceAll('\\', '/'), text: text.replace(/\/\*[\s\S]*?\*\//g, comment => comment.replace(/[^\n]/g, ' ')) }
}).filter(({ text }) => text.trim())

/** Rules with the at-rules around them: `{ selector, body, context: ['@media …'], line }`. Nested bodies of @media/@supports/@layer/@container are walked. */
function contextRules(text) {
  const found = [], stack = []
  let buffer = '', line = 1
  for (const character of text) {
    if (character === '\n') line++
    if (character === '{') { stack.push({ prelude: buffer.trim(), line, body: '' }); buffer = '' }
    else if (character === '}') {
      const top = stack.pop()
      if (top && !top.prelude.startsWith('@')) found.push({ selector: top.prelude, body: top.body + buffer, context: stack.map(item => item.prelude), line: top.line })
      buffer = ''
    } else if (character === ';' && stack.length && !stack.at(-1).prelude.startsWith('@')) { stack.at(-1).body += `${buffer};`; buffer = '' }
    else buffer += character
  }
  return found
}

test('every :hover rule sits inside @media (hover: hover) and (pointer: fine), so a touch press never leaves a hover state behind', () => {
  const offenders = []
  let inside = 0
  for (const { name, text } of allStyles) {
    for (const { selector, context, line } of contextRules(text)) {
      if (!/:hover\b/.test(selector.replace(/:not\((?:[^()]|\([^()]*\))*\)/g, ''))) continue
      // The one media query the app's rule names (a `not (hover: hover)` or a comma list would pass a looser match).
      if (context.some(prelude => /^@media \(hover:\s*hover\) and \(pointer:\s*fine\)$/.test(prelude.replace(/\s+/g, ' ').trim()))) { inside++; continue }
      offenders.push(`${name}:${line} ${selector.replace(/\s+/g, ' ').slice(0, 90)}`)
    }
  }
  assert.ok(inside > 80, `the scan finds the hover rules it guards (${inside})`)
  assert.deepEqual(offenders, [])
})

/** The segments of a `transition` value (split at the commas outside parentheses). */
const segments = value => {
  const parts = []; let depth = 0, current = ''
  for (const character of value) {
    if (character === '(') depth++
    if (character === ')') depth--
    if (character === ',' && depth === 0) { parts.push(current.trim()); current = '' } else current += character
  }
  return [...parts, current.trim()].filter(Boolean)
}

test('every transition names an easing token and no animation or transition uses the bare ease keywords or a literal duration', () => {
  const offenders = []
  let scanned = 0
  for (const { name, text } of allStyles) {
    for (const match of text.matchAll(/(?<![\w-])(transition|animation)\s*:\s*([^;{}]+)(?:;|(?=\}))/g)) {
      scanned++
      const value = match[2].trim(), at = `${name}:${text.slice(0, match.index).split('\n').length} ${match[1]}: ${value.slice(0, 80)}`
      if (/^(none|inherit|initial|unset|revert|var\(--[\w-]+\))$/.test(value)) continue
      // The one functional duration: the thread of the invisible ink follows the hold gesture that fills it, which is not a style.
      if (name === 'src/concealment/style.css' && /^transform 180ms linear/.test(value)) { if (match[1] === 'transition') for (const part of segments(value).slice(1)) if (!/var\([^)]*ease/.test(part)) offenders.push(`${at} (no easing token in "${part.slice(0, 50)}")`); continue }
      const bare = value.replace(/var\((?:[^()]|\([^()]*\))*\)/g, '')
      if (/(?<![\w-])ease(?:-in-out|-in|-out)?(?![\w-])/.test(bare)) { offenders.push(`${at} (bare ease keyword)`); continue }
      if (/(?<![\w.-])\d*\.?\d+m?s\b/.test(bare.replace(/(?<![\w.-])0s\b/g, ''))) { offenders.push(`${at} (literal duration)`); continue }
      if (match[1] === 'transition') for (const part of segments(value)) {
        if (/^(?:0s\b|visibility\b)/.test(part) || /(?<![\w-])(?:ease|cubic-bezier|linear|step-)/.test(part) || /var\([^)]*ease/.test(part) || part === 'none') continue
        offenders.push(`${at} (no easing token in "${part.slice(0, 50)}")`)
      }
    }
  }
  assert.ok(scanned > 150, `the scan finds the declarations it guards (${scanned})`)
  assert.deepEqual(offenders, [])
})

test('a pressed control scales; it never travels (--atlas-press, the editor\'s --md-motion-press)', () => {
  const offenders = []
  let scales = 0
  for (const { name, text } of allStyles) {
    for (const { selector, body, line } of contextRules(text)) {
      if (/:active\b/.test(selector) && /scale\(/.test(body)) scales++
      if (/:active\b/.test(selector) && /(?<![\w-])translate|transform\s*:[^;]*translate/.test(body)) offenders.push(`${name}:${line} ${selector.replace(/\s+/g, ' ').slice(0, 80)}`)
    }
  }
  assert.ok(scales > 0, 'a press scales somewhere')
  assert.deepEqual(offenders, [])
})

test('a disabled control is drawn at one opacity, .5', () => {
  const offenders = []
  for (const { name, text } of allStyles) {
    for (const { selector, body, line } of contextRules(text)) {
      const opacity = body.match(/(?<![\w-])opacity\s*:\s*([\d.]+)/)?.[1]
      if (opacity === undefined || Number(opacity) === 0.5 || Number(opacity) === 1 || Number(opacity) === 0) continue
      if (/:disabled|\[aria-disabled|\[data-disabled|\[disabled\]/.test(selector) && !/__button:disabled/.test(selector)) offenders.push(`${name}:${line} ${selector.replace(/\s+/g, ' ').slice(0, 80)} { opacity: ${opacity} }`)
    }
  }
  assert.deepEqual(offenders, [])
})

test('the block toolbars\' buttons take the host font like every other control (`.bb` carries font-family: inherit)', () => {
  const declared = sheets.flatMap(({ name, text }) => rules(text).filter(({ selector, body }) => /\.bb\b/.test(selector) && /font-weight:\s*500/.test(body) && /font-size:\s*13px/.test(body)).map(({ selector, body }) => ({ name, selector, body })))
  assert.ok(declared.length > 0, 'the shared .bb rule is found')
  for (const { name, selector, body } of declared) assert.match(body, /font-family:\s*inherit/, `${name}: ${selector.replace(/\s+/g, ' ').slice(0, 80)}`)
})

test('an aria-disabled choice is drawn disabled and takes no hover or press (.md-btn)', () => {
  const css = sheets.find(({ name }) => name === 'controls.css').text.replace(/\/\*[\s\S]*?\*\//g, '')
  assert.match(css, /\.md-btn, \.md-btn-primary\)\[aria-disabled=true\]\s*\{[^}]*opacity:\s*\.5/, 'an aria-disabled .md-btn is drawn at .5')
  assert.match(css, /\.md-btn:hover:not\(:disabled, \[aria-disabled=true\]\)/, 'its hover skips it')
  assert.match(css, /:active:not\(:disabled, \[aria-disabled=true\]\)/, 'its press skips it')
})

test('a reduced-motion popover only fades: no transform keyframe plays', () => {
  const css = sheets.find(({ name }) => name === 'controls.css').text.replace(/\/\*[\s\S]*?\*\//g, '')
  const reduced = css.match(/@media \(prefers-reduced-motion: reduce\)\s*\{([\s\S]*?)\n\}/g)?.join('\n') ?? ''
  assert.match(reduced, /@keyframes md-popover-enter\s*\{ from \{ opacity: 0; \} to \{ opacity: 1; \} \}/, 'under reduced motion the popover enters with a fade and no transform')
  assert.match(reduced, /@keyframes md-popover-leave\s*\{ from \{ opacity: 1; \} to \{ opacity: 0; \} \}/, 'and leaves the same way')
})

test('a disabled row of the table menu looks disabled and takes no hover (.bb-table-actions > button)', () => {
  const css = sheets.find(({ name }) => name === 'controls.css').text.replace(/\/\*[\s\S]*?\*\//g, '')
  assert.match(css, /\.md-editor \.bb-table-actions > button:disabled[^{]*\{[^}]*opacity:\s*\.5[^}]*cursor:\s*not-allowed/, 'a disabled menu row is drawn at .5')
  assert.match(css, /\.md-context-menu \[role\^="menuitem"\]\):hover:not\(:disabled, \[aria-disabled=true\]\)/, 'its hover skips a disabled row')
})

test('the image resize handle has a hit area of at least 24 x 44 px beyond its look', () => {
  const css = sheets.find(({ name }) => name === 'imageControls.css').text.replace(/\/\*[\s\S]*?\*\//g, '')
  const handle = css.match(/\.md-image-view \.md-image-resize\s*\{([^}]*)\}/)[1]
  const [width, height] = [Number(handle.match(/(?<![\w-])width:\s*(\d+)px/)[1]), Number(handle.match(/(?<![\w-])height:\s*(\d+)px/)[1])]
  const reach = css.match(/\.md-image-view \.md-image-resize::before\s*\{[^}]*inset:\s*(-?\d+)px\s+(-?\d+)px/)
  assert.ok(reach, 'the handle has a ::before that widens its hit area')
  assert.ok(width + 2 * -Number(reach[2]) >= 24 && height + 2 * -Number(reach[1]) >= 44, `${width + 2 * -Number(reach[2])} x ${height + 2 * -Number(reach[1])}`)
})

test('the separator of the table menu out-ranks the document\'s own hr rule (the menu sits inside .editor-body)', () => {
  const css = sheets.find(({ name }) => name === 'tables.css').text.replace(/\/\*[\s\S]*?\*\//g, '')
  const rule = css.match(/(\.md-editor \.editor-body \.bb-popover\.bb-table-actions hr)\s*\{([^}]*)\}/)
  assert.ok(rule, 'a rule of at least the specificity of `.md-editor.paper .editor-body hr` names the separator')
  for (const declaration of [/height:\s*0/, /margin:\s*4px 0/, /background:\s*none/]) assert.match(rule[2], declaration)
})
