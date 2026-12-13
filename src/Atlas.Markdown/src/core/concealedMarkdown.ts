/**
 * The concealed block in the Markdown dialect (5.4, spec §4.9): a quote whose first line is `[!a-concealed]`, with its settings
 * other than the defaults in braces, `> [!a-concealed] {reveal=button reconcealAfterMs=5000 completeAtPercent=null}`. The reader
 * (engine/markdownImportSyntax.ts) and the concealed plugin's writer share this; EditorMarkdownWriter and MarkdownToRich mirror it.
 */
export const CONCEALED_ALERT = 'a-concealed'

export interface ConcealedMarkdownSettings {
  readonly reveal: 'scratch' | 'button'
  readonly reconcealAfterMs: number | null
  readonly completeAtPercent: number | null
}
const DEFAULTS: ConcealedMarkdownSettings = { reveal: 'scratch', reconcealAfterMs: 1500, completeAtPercent: 70 }
const KEYS = ['reveal', 'reconcealAfterMs', 'completeAtPercent'] as const
const BOUNDS = { reconcealAfterMs: [0, 600000], completeAtPercent: [10, 100] } as const

/** ` {key=value …}` of the settings that differ from the defaults, in a fixed order; empty when none does. */
export function writeConcealedSettings(settings: Partial<ConcealedMarkdownSettings>): string {
  const parts = KEYS.flatMap(key => {
    const value = settings[key] === undefined ? DEFAULTS[key] : settings[key]
    return value === DEFAULTS[key] ? [] : [`${key}=${value === null ? 'null' : String(value)}`]
  })
  return parts.length ? ` {${parts.join(' ')}}` : ''
}

/**
 * The settings of the text after the marker: nothing, or `{…}` with each key at most once; undefined for anything else, an unknown
 * key or an invalid value (`inputStrings.concealedSettingsInvalid`).
 */
export function readConcealedSettings(text: string): ConcealedMarkdownSettings | undefined {
  const match = /^\{([^{}]*)\}$/.exec(text.trim())
  if (!text.trim()) return DEFAULTS
  if (!match) return undefined
  const result: Record<string, unknown> = { ...DEFAULTS }
  const seen = new Set<string>()
  for (const part of match[1]!.trim().split(/\s+/).filter(Boolean)) {
    const [, key = '', value = ''] = /^([A-Za-z]+)=(\S+)$/.exec(part) ?? []
    if (!(KEYS as readonly string[]).includes(key) || seen.has(key)) return undefined
    seen.add(key)
    if (key === 'reveal') {
      if (value !== 'scratch' && value !== 'button') return undefined
      result.reveal = value
      continue
    }
    const [min, max] = BOUNDS[key as keyof typeof BOUNDS]
    const number = value === 'null' ? null : /^\d{1,6}$/.test(value) ? Number(value) : NaN
    if (number !== null && !(number >= min && number <= max)) return undefined
    result[key] = number
  }
  return result as unknown as ConcealedMarkdownSettings
}
