// @vitest-environment jsdom
// The cases of the server's structural Mermaid check (src/Atlas.Server/Platform/Content/MermaidSourceCheck.cs, reported to MCP writers)
// held against Mermaid itself: a case without problem lines is a source Mermaid reads, one with them a source it refuses. So the check,
// which the server's own test holds to the same cases, never warns about a diagram that draws.
import { beforeAll, describe, expect, it } from 'vitest'
import mermaid from 'mermaid'

const fs = await import(/* @vite-ignore */ `node:${'fs'}`) as { readFileSync(path: string, encoding: 'utf8'): string }
const { resolve } = await import(/* @vite-ignore */ `node:${'path'}`) as { resolve(...paths: string[]): string }
// Vitest runs in src/Atlas.Markdown; the cases are the repository's, shared with the server's test.
const fixturePath = resolve((globalThis as unknown as { process: { cwd(): string } }).process.cwd(), '../../tests/fixtures/content/mermaid-check.json')
const fixture = JSON.parse(fs.readFileSync(fixturePath, 'utf8')) as { cases: { name: string; source: string; lines: number[] }[] }

// Mermaid loads each diagram type's parser on its first parse; loaded once here, a cold import under a loaded machine does not count
// against the first case of that type.
beforeAll(async () => {
  mermaid.initialize({ startOnLoad: false })
  await Promise.all(fixture.cases.map(item => mermaid.parse(item.source).catch(() => undefined)))
}, 60_000)

describe('the server\'s Mermaid check cases', () => {
  it.each(fixture.cases.map(item => [item.name, item] as const))('%s', async (_, item) => {
    const accepted = await mermaid.parse(item.source).then(() => true, () => false)
    expect(accepted, item.source).toBe(item.lines.length === 0)
  })
})
