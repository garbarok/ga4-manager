import { describe, it, expect, vi, beforeEach } from 'vitest'
import { mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { z } from 'zod'
import type { CLIExecutor } from './cli/executor.js'
import type { ToolSpec } from './tool-spec.js'
import { ToolError, ErrorCode } from './utils/errors.js'
import { currentContext, type ToolContext } from './utils/tool-context.js'
import { StateStore } from './utils/state-store.js'
import { loadContext } from './utils/project-context-store.js'

// Fake registry: dispatchTool is tested against specs whose behaviour the test controls.
const specs = vi.hoisted(() => new Map<string, unknown>())
vi.mock('./registry.js', () => ({ SPEC_BY_NAME: specs }))

const { dispatchTool, decorate } = await import('./dispatch.js')

interface Exec {
  stdout?: string
  stderr?: string
  exitCode?: number
}
function fakeExecutor(res: Exec = {}) {
  const calls: Array<{ command: string; args: string[]; timeout?: number }> = []
  const executor = {
    execute: async (p: { command: string; args: string[]; timeout?: number }) => {
      calls.push(p)
      return { stdout: res.stdout ?? '', stderr: res.stderr ?? '', exitCode: res.exitCode ?? 0, duration: 1 }
    },
  } as unknown as CLIExecutor
  return { executor, calls }
}

const annotations = { title: 't' }
function def(name: string, extra: Record<string, unknown> = {}) {
  return { name, description: 'd', inputSchema: {}, annotations, ...extra }
}
function register(name: string, spec: Partial<ToolSpec> & { kind: 'cli' | 'native' }) {
  specs.set(name, { tool: def(name), schema: z.object({ n: z.number().optional() }), ...spec })
}

beforeEach(() => specs.clear())

describe('dispatchTool: lookup and input validation', () => {
  it('reports an unknown tool with a hint', async () => {
    const out = await dispatchTool('missing', {}, fakeExecutor().executor)
    expect(out).toStrictEqual({
      isError: true,
      output: { success: false, error: { code: 'NOT_FOUND', message: 'Unknown tool: missing', hint: 'List tools with server_info or `ga4m list`.' } },
    })
  })

  it('lists every invalid field, with (input) for a root-level issue, and hints at the CLI help name', async () => {
    register('my_tool_name', { kind: 'native', schema: z.object({ a: z.number(), b: z.object({ c: z.string() }) }), run: async () => ({ output: {}, isError: false }) })
    const out = await dispatchTool('my_tool_name', { a: 'x', b: { c: 1 } }, fakeExecutor().executor)
    expect(out.isError).toBe(true)
    const err = (out.output as { error: { code: string; message: string; hint: string } }).error
    expect(err.code).toBe('INVALID_INPUT')
    expect(err.message).toMatch(/^Invalid input for my_tool_name: a: .+; b\.c: .+$/)
    expect(err.hint).toBe("See the tool's input schema (ga4m help my-tool-name).")

    register('rooty', { kind: 'native', schema: z.string(), run: async () => ({ output: {}, isError: false }) })
    const root = await dispatchTool('rooty', 42, fakeExecutor().executor)
    expect((root.output as { error: { message: string } }).error.message).toMatch(/^Invalid input for rooty: \(input\): /)
  })

  it('validates undefined and null arguments as an empty object', async () => {
    const seen: unknown[] = []
    register('opt', { kind: 'native', run: async (input) => (seen.push(input), { output: { ok: true }, isError: false }) })
    expect((await dispatchTool('opt', undefined, fakeExecutor().executor)).isError).toBe(false)
    expect((await dispatchTool('opt', null, fakeExecutor().executor)).isError).toBe(false)
    expect(seen).toEqual([{}, {}])
  })

  it('passes the parsed input (defaults applied, unknown keys stripped) and the executor to a native tool', async () => {
    const { executor } = fakeExecutor()
    let received: { input: unknown; executor: unknown } | null = null
    register('nat', {
      kind: 'native',
      schema: z.object({ n: z.number().default(5) }),
      run: async (input, ex) => ((received = { input, executor: ex }), { output: { done: true }, isError: false }),
    })
    const out = await dispatchTool('nat', { extra: 1 }, executor)
    expect(received).toEqual({ input: { n: 5 }, executor })
    expect(out).toStrictEqual({ output: { done: true }, isError: false })
  })

  it('returns a native tool error flag as is', async () => {
    register('nat', { kind: 'native', run: async () => ({ output: { success: false }, isError: true }) })
    expect(await dispatchTool('nat', {}, fakeExecutor().executor)).toStrictEqual({ output: { success: false }, isError: true })
  })
})

describe('dispatchTool: write gate', () => {
  it('refuses a non-read-only tool in read-only mode, and lets a read-only one through', async () => {
    register('w', { kind: 'native', run: async () => ({ output: { ran: true }, isError: false }) })
    register('r', { kind: 'native', tool: def('r', { annotations: { title: 'r', readOnlyHint: true } }), run: async () => ({ output: { ran: true }, isError: false }) })
    const blocked = await dispatchTool('w', {}, fakeExecutor().executor, { GA4M_READ_ONLY: '1' })
    expect(blocked.isError).toBe(true)
    expect(blocked.output).toMatchObject({ success: false, error: { code: 'INVALID_INPUT', message: expect.stringMatching(/read-only mode/) } })
    expect(await dispatchTool('r', {}, fakeExecutor().executor, { GA4M_READ_ONLY: '1' })).toStrictEqual({ output: { ran: true }, isError: false })
  })

  it('blocks a destructive tool unless opted in, and gates on the validated input', async () => {
    const destructive = def('d', { annotations: { title: 'd', destructiveHint: true } })
    const run = async () => ({ output: { ran: true }, isError: false })
    register('d', { kind: 'native', tool: destructive, run })
    expect((await dispatchTool('d', {}, fakeExecutor().executor, {})).isError).toBe(true)
    expect(await dispatchTool('d', {}, fakeExecutor().executor, { GA4M_ALLOW_DESTRUCTIVE: '1' })).toStrictEqual({ output: { ran: true }, isError: false })
    // the schema does not define dry_run, so it is stripped and cannot unlock the tool
    expect((await dispatchTool('d', { dry_run: true }, fakeExecutor().executor, {})).isError).toBe(true)
    register('d2', { kind: 'native', tool: def('d2', { annotations: { title: 'd', destructiveHint: true } }), schema: z.object({ dry_run: z.boolean().optional() }), run })
    expect((await dispatchTool('d2', { dry_run: true }, fakeExecutor().executor, {})).isError).toBe(false)
  })

  it('does not run the tool when the gate refuses', async () => {
    const run = vi.fn(async () => ({ output: {}, isError: false }))
    register('w', { kind: 'native', run })
    await dispatchTool('w', {}, fakeExecutor().executor, { GA4M_READ_ONLY: 'true' })
    expect(run).not.toHaveBeenCalled()
  })
})

describe('dispatchTool: CLI tools', () => {
  const cliSpec = (over: Record<string, unknown> = {}) => ({
    kind: 'cli' as const,
    command: 'gsc',
    schema: z.object({ n: z.number().optional() }),
    buildArgs: (input: { n?: number }) => ['--n', String(input.n ?? 0)],
    parse: (stdout: string, input: { n?: number }) => ({ success: true, stdout, n: input.n }),
    ...over,
  })

  it('passes a null or non-object parse result through as a success', async () => {
    register('nul', cliSpec({ parse: () => null }))
    expect(await dispatchTool('nul', {}, fakeExecutor().executor)).toStrictEqual({ output: null, isError: false })
    register('txt', cliSpec({ parse: () => 'plain text' }))
    expect(await dispatchTool('txt', {}, fakeExecutor().executor)).toStrictEqual({ output: 'plain text', isError: false })
  })

  it('runs the command with built args and the spec timeout, then parses stdout with the input', async () => {
    register('c', cliSpec({ timeoutMs: 90_000 }))
    const { executor, calls } = fakeExecutor({ stdout: 'hello' })
    const out = await dispatchTool('c', { n: 3 }, executor)
    expect(calls).toEqual([{ command: 'gsc', args: ['--n', '3'], timeout: 90_000 }])
    expect(out).toStrictEqual({ output: { success: true, stdout: 'hello', n: 3 }, isError: false })
  })

  it('passes no timeout when the spec has none', async () => {
    register('c', cliSpec())
    const { executor, calls } = fakeExecutor()
    await dispatchTool('c', {}, executor)
    expect(calls[0]!.timeout).toBeUndefined()
  })

  it('treats exit codes 0 and 2 as success and everything else as a failure in the shared shape', async () => {
    register('c', cliSpec())
    expect((await dispatchTool('c', {}, fakeExecutor({ exitCode: 2, stdout: 'x' }).executor)).isError).toBe(false)
    const failed = await dispatchTool('c', {}, fakeExecutor({ exitCode: 1, stderr: 'googleapi: Error 403: nope, forbidden' }).executor)
    expect(failed.isError).toBe(true)
    expect(failed.output).toMatchObject({
      success: false,
      error: { code: 'AUTH_DENIED', message: 'c: googleapi: Error 403: nope' },
      details: { exitCode: 1, stderr: 'googleapi: Error 403: nope, forbidden' },
    })
    const other = await dispatchTool('c', {}, fakeExecutor({ exitCode: 3, stderr: 'weird' }).executor)
    expect(other.output).toMatchObject({ success: false, error: { code: 'CLI_FAILED', message: 'c: weird' } })
  })

  it('does not parse output of a failed run', async () => {
    const parse = vi.fn(() => ({}))
    register('c', cliSpec({ parse }))
    await dispatchTool('c', {}, fakeExecutor({ exitCode: 1, stderr: 'x' }).executor)
    expect(parse).not.toHaveBeenCalled()
  })

  it('turns an exit-0 output that reports success:false into an error', async () => {
    register('c', cliSpec({ parse: () => ({ success: false, error: 'googleapi: Error 404: gone', keep: 1 }) }))
    const out = await dispatchTool('c', {}, fakeExecutor().executor)
    expect(out.isError).toBe(true)
    expect(out.output).toMatchObject({ success: false, keep: 1, error: { code: 'NOT_FOUND', message: 'c: googleapi: Error 404: gone' } })
  })

  it('flags a success:false output whose error is not a string, leaving it untouched', async () => {
    const structured = { success: false, error: { code: 'X', message: 'custom' } }
    register('c', cliSpec({ parse: () => structured }))
    const out = await dispatchTool('c', {}, fakeExecutor().executor)
    expect(out).toStrictEqual({ output: structured, isError: true })
    register('c2', cliSpec({ parse: () => ({ success: false }) }))
    expect(await dispatchTool('c2', {}, fakeExecutor().executor)).toStrictEqual({ output: { success: false }, isError: true })
  })

  it.each([
    ['success true', { success: true }],
    ['no success field', { rows: [] }],
    ['success as a string', { success: 'false' }],
    ['null', null],
    ['a string', 'text'],
    ['a number', 0],
    ['an array', [1]],
    ['undefined', undefined],
  ])('does not flag %s as an error', async (_label, parsed) => {
    register('c', cliSpec({ parse: () => parsed }))
    expect(await dispatchTool('c', {}, fakeExecutor().executor)).toStrictEqual({ output: parsed, isError: false })
  })
})

describe('dispatchTool: thrown errors', () => {
  it('keeps the code and hint of a ToolError', async () => {
    register('t', { kind: 'native', run: async () => { throw new ToolError(ErrorCode.QUOTA_EXCEEDED, 'too many', 'wait') } })
    expect(await dispatchTool('t', {}, fakeExecutor().executor)).toStrictEqual({
      isError: true,
      output: { success: false, error: { code: 'QUOTA_EXCEEDED', message: 'too many', hint: 'wait' } },
    })
  })

  it('reports any other error as UPSTREAM_5XX with the tool name, without a hint', async () => {
    register('t', { kind: 'native', run: async () => { throw new Error('kaboom') } })
    expect(await dispatchTool('t', {}, fakeExecutor().executor)).toStrictEqual({
      isError: true,
      output: { success: false, error: { code: 'UPSTREAM_5XX', message: 't failed: kaboom' } },
    })
    register('s', { kind: 'native', run: async () => { throw 'plain string' } })
    expect((await dispatchTool('s', {}, fakeExecutor().executor)).output).toMatchObject({ error: { message: 's failed: plain string' } })
  })

  it('also catches a throwing executor, buildArgs and parse', async () => {
    const base = { kind: 'cli' as const, command: 'x', schema: z.object({}), buildArgs: () => [], parse: () => ({}) }
    register('e1', { ...base, buildArgs: () => { throw new Error('bad args') } })
    register('e2', { ...base, parse: () => { throw new Error('bad parse') } })
    expect((await dispatchTool('e1', {}, fakeExecutor().executor)).output).toMatchObject({ error: { message: 'e1 failed: bad args' } })
    expect((await dispatchTool('e2', {}, fakeExecutor().executor)).output).toMatchObject({ error: { message: 'e2 failed: bad parse' } })
    const throwing = { execute: async () => { throw new ToolError(ErrorCode.NOT_FOUND, 'no binary', 'install it') } } as unknown as CLIExecutor
    expect((await dispatchTool('e1', {}, throwing)).output).toMatchObject({ error: { code: 'UPSTREAM_5XX' } })
    register('e3', base)
    expect((await dispatchTool('e3', {}, throwing)).output).toMatchObject({ error: { code: 'NOT_FOUND', hint: 'install it' } })
  })
})

describe('dispatchTool: tool context, cache report and research log', () => {
  it('opens a context from the raw args and the env during the call', async () => {
    let seen: ToolContext | undefined
    register('ctx', {
      kind: 'native',
      schema: z.object({}).passthrough(),
      run: async () => ((seen = currentContext()), { output: { ok: true }, isError: false }),
    })
    const dir = mkdtempSync(join(tmpdir(), 'ga4-flow-'))
    await dispatchTool('ctx', { site: 'sc-domain:example.com', state_dir: dir, refresh_cache: true }, fakeExecutor().executor, {})
    expect(seen).toMatchObject({ tool: 'ctx', site: 'example.com', stateDir: dir, refresh: true, lookups: [] })
    expect(currentContext()).toBeUndefined()
  })

  it('decorates a native result with the research log and cache report, and logs billed lookups', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'ga4-flow-'))
    register('paid', {
      kind: 'native',
      schema: z.object({}).passthrough(),
      run: async () => {
        const ctx = currentContext()!
        ctx.lookups.push({ path: 'serp/x', params: { keyword: 'a' }, cost_usd: 0.002, from_cache: false })
        ctx.lookups.push({ path: 'serp/x', params: { keyword: 'b' }, cost_usd: 0, from_cache: true, cached_at: '2026-01-01T00:00:00.000Z' })
        return { output: { success: true, rows: 1 }, isError: false }
      },
    })
    const out = await dispatchTool('paid', { site: 'example.com', state_dir: dir }, fakeExecutor().executor, {})
    expect(out.isError).toBe(false)
    expect(out.output).toMatchObject({
      success: true,
      rows: 1,
      research_log: { site: 'example.com', appended: 1 },
      cache: { hits: 1, misses: 1, cached_at: ['2026-01-01T00:00:00.000Z'] },
    })
    const log = loadContext(new StateStore(dir), 'example.com').research_log
    expect(log).toHaveLength(1)
    expect(log[0]).toMatchObject({ tool: 'paid', endpoint: 'serp/x', cost_usd: 0.002 })
  })

  it('decorates an error result too, keeping its error flag', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'ga4-flow-'))
    register('paid', {
      kind: 'native',
      schema: z.object({}).passthrough(),
      run: async () => {
        currentContext()!.lookups.push({ path: 'p', params: {}, cost_usd: 0.1, from_cache: false })
        return { output: { success: false, error: { code: 'X', message: 'm' } }, isError: true }
      },
    })
    const out = await dispatchTool('paid', { site: 'example.com', state_dir: dir }, fakeExecutor().executor, {})
    expect(out.isError).toBe(true)
    expect(out.output).toMatchObject({ success: false, research_log: { site: 'example.com', appended: 1 } })
  })
})

describe('decorate', () => {
  const dir = () => mkdtempSync(join(tmpdir(), 'ga4-dec-'))
  const ctx = (stateDir: string, site: string | null, lookups: ToolContext['lookups'], tool = 'tool_x'): ToolContext => ({ tool, site, stateDir, refresh: false, lookups })
  const billed = (path: string, cost = 0.01) => ({ path, params: {}, cost_usd: cost, from_cache: false })
  const hit = (cachedAt?: string) => ({ path: 'p', params: {}, cost_usd: 0, from_cache: true, ...(cachedAt ? { cached_at: cachedAt } : {}) })

  it('leaves every output shape alone when there were no lookups', () => {
    for (const o of [{ a: 1 }, null, 'x', [1], undefined, 0]) expect(decorate(o, ctx(dir(), 'example.com', []))).toBe(o)
  })

  it('returns non-object outputs unchanged but still logs billed lookups', () => {
    const d = dir()
    const c = ctx(d, 'example.com', [billed('a'), billed('b')])
    for (const o of ['text', null, 7, [1, 2], undefined]) expect(decorate(o, c, new Date('2026-02-03T04:05:06Z'))).toBe(o)
    expect(loadContext(new StateStore(d), 'example.com').research_log.length).toBeGreaterThan(0)
  })

  it('reports the number of billed lookups logged and the tool name', () => {
    const d = dir()
    const out = decorate({ ok: 1 }, ctx(d, 'example.com', [billed('a'), billed('b'), billed('c')], 'my_tool'), new Date('2026-02-03T04:05:06Z')) as Record<string, unknown>
    expect(out).toStrictEqual({ ok: 1, research_log: { site: 'example.com', appended: 3 } })
    const log = loadContext(new StateStore(d), 'example.com').research_log
    expect(log.map((e) => [e.tool, e.endpoint, e.at])).toEqual([
      ['my_tool', 'a', '2026-02-03T04:05:06.000Z'],
      ['my_tool', 'b', '2026-02-03T04:05:06.000Z'],
      ['my_tool', 'c', '2026-02-03T04:05:06.000Z'],
    ])
  })

  it('with only cache hits, logs nothing and reports misses 0', () => {
    const d = dir()
    const out = decorate({ ok: 1 }, ctx(d, 'example.com', [hit('2026-01-01T00:00:00.000Z'), hit('2026-01-01T00:00:00.000Z'), hit('2026-01-02T00:00:00.000Z')])) as Record<string, any>
    expect(out.research_log).toStrictEqual({ site: 'example.com', appended: 0 })
    expect(out.cache).toStrictEqual({
      hits: 3,
      misses: 0,
      cached_at: ['2026-01-01T00:00:00.000Z', '2026-01-02T00:00:00.000Z'],
      note: '3 of 3 DataForSEO lookups came from the local cache at no cost. Pass refresh_cache: true to buy fresh data.',
    })
    expect(loadContext(new StateStore(d), 'example.com').research_log).toEqual([])
  })

  it('drops missing cached_at values and counts the total in the note', () => {
    const out = decorate({}, ctx(dir(), 'example.com', [hit(), hit('2026-01-01T00:00:00.000Z'), billed('z')])) as Record<string, any>
    expect(out.cache).toMatchObject({ hits: 2, misses: 1, cached_at: ['2026-01-01T00:00:00.000Z'] })
    expect(out.cache.note).toMatch(/^2 of 3 DataForSEO lookups/)
  })

  it('has no cache block without hits', () => {
    const out = decorate({ ok: 1 }, ctx(dir(), 'example.com', [billed('a')])) as Record<string, unknown>
    expect(out).not.toHaveProperty('cache')
    expect(out).toHaveProperty('research_log')
  })

  it('explains the missing site when billed lookups cannot be logged, but not for cache hits', () => {
    const d = dir()
    const noSite = decorate({}, ctx(d, null, [billed('a')])) as Record<string, any>
    expect(noSite.research_log).toStrictEqual({
      site: null,
      appended: 0,
      note: 'Paid lookups were not logged: the input names no site. Pass `site`, or set GA4M_DEFAULT_SITE.',
    })
    const hitsOnly = decorate({}, ctx(d, null, [hit('2026-01-01T00:00:00.000Z')])) as Record<string, any>
    expect(hitsOnly.research_log).toStrictEqual({ site: null, appended: 0 })
  })

  it('keeps the output fields and lets the decoration win on a name clash', () => {
    const out = decorate({ a: 1, research_log: 'old' }, ctx(dir(), 'example.com', [billed('a')])) as Record<string, any>
    expect(out.a).toBe(1)
    expect(out.research_log).toMatchObject({ appended: 1 })
  })
})
