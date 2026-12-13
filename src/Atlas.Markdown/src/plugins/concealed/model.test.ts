import { afterEach, expect, it } from 'vitest'
import { setMarkdownStrings } from '../../core'
import { reconcealChoices, reconcealSummary } from './model'

afterEach(() => { setMarkdownStrings({ locale: 'cs-CZ' }) })

it('writes the seconds of the re-conceal choices in the interface\'s locale', () => {
  expect(reconcealSummary(1500)).toContain('1,5 s')
  setMarkdownStrings({ locale: 'en-US' })
  expect(reconcealSummary(1500)).toContain('1.5 s')
  expect(reconcealChoices()[1]![1]).toContain('1.5 s')
})
