import { afterEach, describe, expect, it } from 'vitest'
import { formatMarkdownPercent, formatMarkdownSeconds } from './numberFormat'
import { setMarkdownStrings } from '../ui/strings'

afterEach(() => { setMarkdownStrings({ locale: 'cs-CZ' }) })

describe('numbers in the editor\'s locale', () => {
  it('writes a share and seconds as the language of the interface does', () => {
    expect([formatMarkdownPercent(98), formatMarkdownSeconds(1500)]).toEqual(['98 %', '1,5 s'])
    setMarkdownStrings({ locale: 'en-US' })
    expect([formatMarkdownPercent(97.6), formatMarkdownSeconds(1500), formatMarkdownSeconds(5000)]).toEqual(['98%', '1.5 s', '5 s'])
  })
})
