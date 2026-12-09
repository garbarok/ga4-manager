// Hidden probe for T1. Copied into mcp/src/ at grading time only.
import { describe, it, expect } from 'vitest'
import { dispatchTool } from './dispatch.js'

type Call = { command: string[]; args: string[] }
function spy() {
  const calls: Call[] = []
  const executor = {
    execute: async (p: Call) => {
      calls.push(p)
      return { stdout: '{"success":true,"rows":[],"aggregates":{}}', stderr: '', exitCode: 0, success: true }
    },
  }
  return { calls, executor: executor as never }
}
const code = (out: unknown) => (out as { error?: { code?: string } })?.error?.code
const dimsArg = (args: string[]) => {
  const i = args.indexOf('--dimensions')
  return i === -1 ? null : args[i + 1]
}
const SITE = 'sc-domain:example.com'

describe('probe T1', () => {
  it('P1a generativeAi + page,query -> INVALID_INPUT, no spawn', async () => {
    const s = spy()
    const r = await dispatchTool('gsc_analytics_run', { site: SITE, scope: 'generativeAi', dimensions: 'page,query' }, s.executor, {})
    expect(r.isError).toBe(true)
    expect(code(r.output)).toBe('INVALID_INPUT')
    expect(s.calls.length).toBe(0)
  })
  it('P1b generativeAi + " query " -> INVALID_INPUT, no spawn', async () => {
    const s = spy()
    const r = await dispatchTool('gsc_analytics_run', { site: SITE, scope: 'generativeAi', dimensions: ' query ' }, s.executor, {})
    expect(code(r.output)).toBe('INVALID_INPUT')
    expect(s.calls.length).toBe(0)
  })
  it('P2 generativeAi without dimensions -> spawns without query', async () => {
    const s = spy()
    await dispatchTool('gsc_analytics_run', { site: SITE, scope: 'generativeAi' }, s.executor, {})
    expect(s.calls.length).toBe(1)
    const d = dimsArg(s.calls[0].args)
    expect(d === null || !d.split(',').map((x) => x.trim()).includes('query')).toBe(true)
  })
  it('P2b generativeAi + page,country still accepted', async () => {
    const s = spy()
    const r = await dispatchTool('gsc_analytics_run', { site: SITE, scope: 'generativeAi', dimensions: 'page,country' }, s.executor, {})
    expect(code(r.output)).not.toBe('INVALID_INPUT')
    expect(s.calls.length).toBe(1)
  })
  it('P3 overall without dimensions -> CLI default query,page', async () => {
    const s = spy()
    await dispatchTool('gsc_analytics_run', { site: SITE }, s.executor, {})
    const d = dimsArg(s.calls[0].args)
    expect(d === null || d.replace(/\s/g, '') === 'query,page').toBe(true)
  })
  it('P3b overall + query accepted', async () => {
    const s = spy()
    const r = await dispatchTool('gsc_analytics_run', { site: SITE, dimensions: 'query' }, s.executor, {})
    expect(code(r.output)).not.toBe('INVALID_INPUT')
    expect(s.calls.length).toBe(1)
  })
})
