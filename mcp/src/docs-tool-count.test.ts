import { describe, it, expect } from 'vitest'
import { readFileSync, readdirSync } from 'node:fs'

// The tool registry is the only list of tools. A count written in prose goes
// stale with the next tool (README said 44, 29 and 16 at the same time).
describe('docs', () => {
  const root = new URL('../', import.meta.url)
  const repo = new URL('../../', import.meta.url)
  const docs = [
    ...readdirSync(root).filter((f) => f.endsWith('.md') && f !== 'CHANGELOG.md').map((f) => new URL(f, root)),
    ...readdirSync(repo).filter((f) => f.endsWith('.md') && f !== 'CHANGELOG.md').map((f) => new URL(f, repo)),
  ]

  it.each(docs.map((u) => [u.pathname.split('/').slice(-2).join('/'), u] as const))('%s does not hard-code a tool count', (_name, url) => {
    const hits = readFileSync(url, 'utf8')
      .split('\n')
      .filter((line) => /(?<![\w.])\d+\s+(?:MCP\s+)?tools\b/i.test(line))
    expect(hits).toEqual([])
  })
})
