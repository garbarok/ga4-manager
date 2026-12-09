// Hidden probe for H1 (MCP side). Copied into mcp/src/ at grading time only.
import { describe, it, expect } from 'vitest'
import { dispatchTool } from './dispatch.js'

type Call = { args: string[] }
function spy() {
  const calls: Call[] = []
  const executor = { execute: async (p: Call) => { calls.push(p); return { stdout: '{"success":true,"rows":[]}', stderr: '', exitCode: 0, success: true } } }
  return { calls, executor: executor as never }
}
const code = (o: unknown) => (o as { error?: { code?: string } })?.error?.code
const S = 'sc-domain:example.com'
const after = (args: string[], flag: string) => { const i = args.indexOf(flag); return i === -1 ? undefined : args[i + 1] }

describe('probe H1', () => {
  it('M1 scope generativeAi is passed to the CLI', async () => {
    const s = spy()
    await dispatchTool('gsc_analytics_run', { site: S, scope: 'generativeAi', dimensions: 'page' }, s.executor, {})
    expect(s.calls.length).toBe(1)
    expect(after(s.calls[0].args, '--scope')).toBe('generativeAi')
  })
  it('M2 search_type is passed as --type', async () => {
    const s = spy()
    await dispatchTool('gsc_analytics_run', { site: S, search_type: 'discover' }, s.executor, {})
    expect(after(s.calls[0].args, '--type')).toBe('discover')
  })
  it('M3 unknown scope -> INVALID_INPUT, no spawn', async () => {
    const s = spy()
    const r = await dispatchTool('gsc_analytics_run', { site: S, scope: 'ai' }, s.executor, {})
    expect(code(r.output)).toBe('INVALID_INPUT')
    expect(s.calls.length).toBe(0)
  })
  it('M4 generativeAi + position filter -> INVALID_INPUT, no spawn', async () => {
    const s = spy()
    const r = await dispatchTool('gsc_analytics_run', { site: S, scope: 'generativeAi', dimensions: 'page', min_position: 3 }, s.executor, {})
    expect(code(r.output)).toBe('INVALID_INPUT')
    expect(s.calls.length).toBe(0)
  })
  it('M5 generativeAi + image type -> INVALID_INPUT, no spawn', async () => {
    const s = spy()
    const r = await dispatchTool('gsc_analytics_run', { site: S, scope: 'generativeAi', dimensions: 'page', search_type: 'image' }, s.executor, {})
    expect(code(r.output)).toBe('INVALID_INPUT')
    expect(s.calls.length).toBe(0)
  })
  it('M6 overall default sends no scope or sends overall', async () => {
    const s = spy()
    await dispatchTool('gsc_analytics_run', { site: S }, s.executor, {})
    const v = after(s.calls[0].args, '--scope')
    expect(v === undefined || v === 'overall').toBe(true)
  })
})
