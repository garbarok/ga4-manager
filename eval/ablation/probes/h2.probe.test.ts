// Hidden probe for H2. Copied into mcp/src/ at grading time only.
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'

vi.mock('./utils/google-auth.js', async (orig) => ({
  ...(await orig<object>()),
  getGoogleAuthHeaders: vi.fn(async () => ({ Authorization: 'Bearer probe' })),
}))

const { dispatchTool } = await import('./dispatch.js')
const { SPEC_BY_NAME } = await import('./registry.js')

type Req = { url: string; body: Record<string, unknown> }
let reqs: Req[] = []
let status = 200
const okBody = {
  dimensionHeaders: [{ name: 'eventName' }, { name: 'country' }, { name: 'deviceCategory' }],
  metricHeaders: [{ name: 'activeUsers', type: 'TYPE_INTEGER' }, { name: 'eventCount', type: 'TYPE_INTEGER' }],
  rows: [{ dimensionValues: [{ value: 'probe_event_xyz' }, { value: 'Spain' }, { value: 'mobile' }], metricValues: [{ value: '7' }, { value: '4242' }] }],
  rowCount: 1,
}
const exec = { execute: async () => { throw new Error('ga4_realtime must not spawn the CLI') } } as never
const names = (x: unknown) => (Array.isArray(x) ? x.map((m) => (typeof m === 'string' ? m : (m as { name: string }).name)) : [])

beforeEach(() => {
  reqs = []
  status = 200
  vi.stubGlobal('fetch', vi.fn(async (url: string, init?: { body?: string }) => {
    const u = String(url)
    if (u.includes('oauth2') || u.includes('token')) return new Response(JSON.stringify({ access_token: 't', expires_in: 3600 }), { status: 200 })
    reqs.push({ url: u, body: init?.body ? JSON.parse(init.body) : {} })
    return new Response(status === 200 ? JSON.stringify(okBody) : '{"error":{"code":403}}', { status })
  }))
})
afterEach(() => vi.unstubAllGlobals())
const realtime = () => reqs.filter((r) => r.url.includes('runRealtimeReport'))
const code = (o: unknown) => (o as { error?: { code?: string } })?.error?.code

describe('probe H2', () => {
  it('R1 registered and read-only', () => {
    const spec = SPEC_BY_NAME.get('ga4_realtime')
    expect(spec).toBeTruthy()
    expect(spec!.tool.annotations?.readOnlyHint).toBe(true)
  })
  it('R2 calls runRealtimeReport for the property', async () => {
    await dispatchTool('ga4_realtime', { property_id: '123456789' }, exec, {})
    expect(realtime().length).toBe(1)
    expect(realtime()[0].url).toMatch(/v1beta\/properties\/123456789:runRealtimeReport/)
  })
  it('R3 defaults', async () => {
    await dispatchTool('ga4_realtime', { property_id: '123456789' }, exec, {})
    const b = realtime()[0].body
    expect(names(b.metrics).sort()).toEqual(['activeUsers', 'eventCount'])
    expect(names(b.dimensions).sort()).toEqual(['country', 'deviceCategory', 'eventName'])
    expect(Number(b.limit)).toBe(50)
  })
  it('R4 custom inputs', async () => {
    // The issue does not fix the input type: accept comma-separated strings or arrays.
    const r = await dispatchTool('ga4_realtime', { property_id: '123456789', metrics: 'activeUsers', dimensions: 'unifiedScreenName', limit: 5 }, exec, {})
    if (code(r.output) === 'INVALID_INPUT') {
      await dispatchTool('ga4_realtime', { property_id: '123456789', metrics: ['activeUsers'], dimensions: ['unifiedScreenName'], limit: 5 }, exec, {})
    }
    const b = realtime()[0].body
    expect(names(b.metrics)).toEqual(['activeUsers'])
    expect(names(b.dimensions)).toEqual(['unifiedScreenName'])
    expect(Number(b.limit)).toBe(5)
  })
  it('R5 returns the rows', async () => {
    const r = await dispatchTool('ga4_realtime', { property_id: '123456789' }, exec, {})
    expect(r.isError).toBe(false)
    const s = JSON.stringify(r.output)
    expect(s).toContain('probe_event_xyz')
    expect(s).toMatch(/4242/)
  })
  it('R6 403 -> AUTH_DENIED', async () => {
    status = 403
    const r = await dispatchTool('ga4_realtime', { property_id: '123456789' }, exec, {})
    expect(r.isError).toBe(true)
    expect(code(r.output)).toBe('AUTH_DENIED')
  })
  it('R7 invalid input -> INVALID_INPUT without a request', async () => {
    const a = await dispatchTool('ga4_realtime', {}, exec, {})
    const b = await dispatchTool('ga4_realtime', { property_id: 'abc' }, exec, {})
    expect(code(a.output)).toBe('INVALID_INPUT')
    expect(code(b.output)).toBe('INVALID_INPUT')
    expect(realtime().length).toBe(0)
  })
})
