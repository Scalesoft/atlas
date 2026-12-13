import { describe, expect, it } from 'vitest'
import { insideFence, markdownCompletions, type SourceCompletion, type SourcePageQuery } from './markdownCompletion'

const at = (line: string, options: Partial<Parameters<typeof markdownCompletions>[2]> = {}) =>
  markdownCompletions(line, line.length + 1, { explicit: false, insideFence: () => false, ...options })
const items = (line: string, options?: Partial<Parameters<typeof markdownCompletions>[2]>) => at(line, options) as readonly SourceCompletion[]

describe('page source completion', () => {
  it('offers an empty block first after an opening fence, then the components of Atlas and code languages', () => {
    const list = items('```')
    expect(list[0]).toMatchObject({ label: '```', insert: '\n$0\n```', from: 4 })
    expect(list.map(item => item.label)).toEqual(expect.arrayContaining(['```a-table', '```a-chart', '```a-contact', '```a-openapi', '```mermaid', '```powershell']))
    expect(list.find(item => item.label === '```a-overview')!.insert).toBe('a-overview\nkind: ${1|contacts,issues,requirements|}\n```')
    // A typed word is replaced, and the closing fence repeats the opening one.
    const typed = items('~~~~pow')
    expect(typed.find(item => item.label === '~~~~powershell')).toMatchObject({ from: 5, insert: 'powershell\n$0\n~~~~' })
  })

  it('keeps the quote of a callout on every inserted line and offers nothing for a closing fence', () => {
    expect(items('> ```').find(item => item.label === '```a-contact')!.insert).toBe('a-contact\n> - name: ${1}\n> ```')
    expect(at('```', { insideFence: () => true })).toBeUndefined()
    const lines = (...text: string[]) => (line: number) => text[line - 1]!
    expect(insideFence(lines('```js', 'x', ''), 3)).toBe(true)
    expect(insideFence(lines('````md', '```', 'x', '````', ''), 5)).toBe(false)
    expect(insideFence(lines('```js', 'x', '```', ''), 4)).toBe(false)
    // Asked on every key: plain typing never reads the lines above.
    expect(at('Odstavec a', { insideFence: () => { throw new Error('read the document') } })).toBeUndefined()
  })

  it('offers the five kinds of a callout after `> [`', () => {
    const list = items('> [!WA')
    expect(list.map(item => item.label)).toEqual(['[!NOTE]', '[!TIP]', '[!IMPORTANT]', '[!WARNING]', '[!CAUTION]', '[!a-concealed]'])
    expect(list[3]).toMatchObject({ from: 3, insert: '[!WARNING]\n> $0' })
    expect(at('[!WA')).toBeUndefined()
  })

  it('asks the host for pages after `[[`, taking the closing brackets the editor added', () => {
    const line = 'Viz [[Prov]] dál'
    expect(markdownCompletions(line, 11, { explicit: false, insideFence: () => false })).toEqual<SourcePageQuery>({ query: 'Prov', from: 5, to: 13 })
    expect(at('[[')).toEqual({ query: '', from: 1, to: 3 })
  })

  it('offers block starters only when asked, with an escaped date for a timed item', () => {
    expect(at('')).toBeUndefined()
    const list = items('> ', { explicit: true, now: new Date(2026, 11, 8, 9, 5) })
    expect(list.find(item => item.label === '- [ ]')!.insert).toBe('- [ ] $0')
    expect(list.find(item => item.label === '- D. M. RRRR')!.insert).toBe('- 8\\\\. 12. 2026 09:05 — $0')
    expect(list.find(item => item.label === '```a-contact')!.insert).toBe('```a-contact\n> - name: ${1}\n> ```')
    expect(list.find(item => item.label === '$$')!.insert).toBe('\\$\\$\n> $0\n> \\$\\$')
    expect(at('text', { explicit: true })).toBeUndefined()
  })
})
