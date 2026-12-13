import { markdownStrings } from '../ui/strings'

/** A share in percent in the editor's locale: 98 is „98 %“ in Czech, „98%“ in English. */
export const formatMarkdownPercent = (percent: number) => new Intl.NumberFormat(markdownStrings.locale, { style: 'percent', maximumFractionDigits: 0 }).format(percent / 100)

/** Milliseconds as seconds with at most one decimal in the editor's locale: 1500 is „1,5 s“ in Czech, „1.5 s“ in English. */
export const formatMarkdownSeconds = (milliseconds: number) => `${new Intl.NumberFormat(markdownStrings.locale, { maximumFractionDigits: 1 }).format(milliseconds / 1000)} s`
