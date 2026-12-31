import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest'
import { mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import {
  priceRequests,
  pricePathFor,
  lookupPrice,
  pagesFor,
  gatePaidRun,
  estimatePlan,
  resetPriceCache,
  gateSchemaProperties,
  gateZodShape,
  type PlannedRequest,
} from './paid-gate.js'
import { z } from 'zod'
import { cacheKey, writeCache } from './lookup-cache.js'
import { dataforseoRequest } from './dataforseo-client.js'
import { runWithContext, type ToolContext } from './tool-context.js'
import { resetSpend } from './spend-guard.js'

const TREE = {
  serp: { live: { advanced: { priority_normal: [{ cost_type: 'per_request', cost: 0.002 }] } } },
  dataforseo_labs: {
    serp_competitors: {
      live: {
        priority_normal: [
          { cost_type: 'per_result', cost: 0.0001 },
          { cost_type: 'per_request', cost: 0.01 },
        ],
      },
    },
  },
}

function userDataResponse(balance: number) {
  return new Response(
    JSON.stringify({ status_code: 20000, tasks: [{ status_code: 20000, cost: 0, result: [{ money: { balance }, price: TREE }] }] }),
    { status: 200 },
  )
}

describe('price lookup', () => {
  it('drops engine segments the price tree does not have', () => {
    expect(pricePathFor('serp/google/organic/live/advanced')).toBe('serp/live/advanced')
    expect(pricePathFor('ai_optimization/chat_gpt/llm_scraper/live/advanced')).toBe('ai_optimization/llm_scraper/live/advanced')
    expect(pricePathFor('dataforseo_labs/google/serp_competitors/live')).toBe('dataforseo_labs/serp_competitors/live')
  })
  it('sums per-request and per-result leaves, and falls back to built-ins', () => {
    expect(lookupPrice(TREE, 'dataforseo_labs/google/serp_competitors/live')).toEqual({ per_request: 0.01, per_result: 0.0001 })
    expect(lookupPrice(null, 'serp/google/organic/live/advanced')).toEqual({ per_request: 0.002, per_result: 0 })
    expect(lookupPrice(null, 'nope/x')).toBeNull()
  })
  it('bills SERP depth per 10 results', () => {
    expect(pagesFor('serp/google/organic/live/advanced', { depth: 100 })).toBe(10)
    expect(pagesFor('serp/google/organic/live/advanced', {})).toBe(1)
    expect(pagesFor('dataforseo_labs/google/serp_competitors/live', { depth: 100 })).toBe(1)
  })
})

describe('priceRequests', () => {
  it('groups lines by endpoint and counts cached requests as free', () => {
    const plan = [
      { path: 'serp/google/organic/live/advanced', task: { keyword: 'a', depth: 20 } },
      { path: 'serp/google/organic/live/advanced', task: { keyword: 'b', depth: 20 } },
      { path: 'dataforseo_labs/google/serp_competitors/live', task: { keywords: ['a'] }, expected_results: 100 },
    ]
    const est = priceRequests(plan, TREE, (r) => r.task.keyword === 'b')
    expect(est.total_usd).toBe(0.004 + 0.02)
    expect(est.cached_requests).toBe(1)
    expect(est.lines[0]).toMatchObject({ requests: 2, cached_requests: 1, pages_per_request: 2, subtotal_usd: 0.004 })
    expect(est.price_source).toBe('live')
  })
  it('adds a measured surcharge unless the request is cached', () => {
    const plan = [
      { path: 'serp/google/ai_mode/live/advanced', task: { keyword: 'a' }, surcharge_usd: 0.002 },
      { path: 'serp/google/ai_mode/live/advanced', task: { keyword: 'b' }, surcharge_usd: 0.002 },
    ]
    expect(priceRequests(plan, TREE, (r) => r.task.keyword === 'b').total_usd).toBe(0.004)
  })
  it('notes unknown endpoints and LLM token allowance', () => {
    const est = priceRequests(
      [
        { path: 'mystery/live', task: {} },
        { path: 'ai_optimization/claude/llm_responses/live', task: {} },
      ],
      null,
    )
    expect(est.notes.join(' ')).toMatch(/no known price/)
    expect(est.notes.join(' ')).toMatch(/model tokens/)
    expect(est.total_usd).toBeCloseTo(0.0106, 6)
  })
})

describe('gatePaidRun', () => {
  const plan = [{ path: 'serp/google/organic/live/advanced', task: { keyword: 'k', depth: 100 } }] // $0.02
  beforeEach(() => {
    resetPriceCache()
    resetSpend()
    vi.stubEnv('DATAFORSEO_USERNAME', 'u')
    vi.stubEnv('DATAFORSEO_PASSWORD', 'p')
  })
  afterEach(() => {
    vi.unstubAllEnvs()
    vi.restoreAllMocks()
  })

  it('estimate_only returns the estimate without spending', async () => {
    vi.spyOn(global, 'fetch').mockResolvedValue(userDataResponse(10))
    const out = await gatePaidRun(plan, { max_cost_usd: 1, estimate_only: true })
    expect(out.proceed).toBe(false)
    if (!out.proceed) expect(out.output).toMatchObject({ success: true, estimate_only: true, would_run: true, balance_usd: 10 })
  })

  it('refuses above max_cost_usd', async () => {
    vi.spyOn(global, 'fetch').mockResolvedValue(userDataResponse(10))
    const out = await gatePaidRun(plan, { max_cost_usd: 0.01, estimate_only: false })
    expect(out.proceed).toBe(false)
    if (!out.proceed) expect(out.output).toMatchObject({ success: false, error: { code: 'INVALID_INPUT' } })
  })

  it('refuses when the balance is below the estimate', async () => {
    vi.spyOn(global, 'fetch').mockResolvedValue(userDataResponse(0.01))
    const out = await gatePaidRun(plan, { max_cost_usd: 5, estimate_only: false })
    expect(out.proceed).toBe(false)
    if (!out.proceed) expect(out.output).toMatchObject({ success: false, error: { code: 'QUOTA_EXCEEDED' } })
  })

  it('proceeds within cap and balance', async () => {
    vi.spyOn(global, 'fetch').mockResolvedValue(userDataResponse(10))
    const out = await gatePaidRun(plan, { max_cost_usd: 5, estimate_only: false })
    expect(out).toMatchObject({ proceed: true, balance_usd: 10, estimate: { total_usd: 0.02 } })
  })
})

describe('lookup cache through dataforseoRequest', () => {
  beforeEach(() => {
    resetSpend()
    vi.stubEnv('DATAFORSEO_USERNAME', 'u')
    vi.stubEnv('DATAFORSEO_PASSWORD', 'p')
  })
  afterEach(() => {
    vi.unstubAllEnvs()
    vi.restoreAllMocks()
  })

  function ctx(dir: string, refresh = false): ToolContext {
    return { tool: 't', site: 'example.com', stateDir: dir, refresh, lookups: [] }
  }

  it('serves a repeat from cache at no cost, and refresh_cache bypasses it', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'ga4-cache-'))
    const fetchMock = vi.spyOn(global, 'fetch').mockImplementation(async () =>
      new Response(JSON.stringify({ status_code: 20000, tasks: [{ status_code: 20000, cost: 0.002, result: [{ n: 1 }] }] })),
    )
    const req = { path: 'serp/google/organic/live/advanced', task: { keyword: 'k', depth: 10 } }

    const c1 = ctx(dir)
    const first = await runWithContext(c1, () => dataforseoRequest(req))
    expect(first.cost).toBe(0.002)
    expect(c1.lookups[0]).toMatchObject({ from_cache: false, cost_usd: 0.002, params: { keyword: 'k', depth: 10 } })

    const c2 = ctx(dir)
    const second = await runWithContext(c2, () => dataforseoRequest({ ...req, task: { depth: 10, keyword: 'k' } }))
    expect(second).toEqual({ items: [{ n: 1 }], cost: 0 })
    expect(c2.lookups[0]).toMatchObject({ from_cache: true })
    expect(fetchMock).toHaveBeenCalledTimes(1)

    const c3 = ctx(dir, true)
    await runWithContext(c3, () => dataforseoRequest(req))
    expect(fetchMock).toHaveBeenCalledTimes(2)
  })

  it('does not cache outside a tool context (direct calls stay unchanged)', async () => {
    const fetchMock = vi.spyOn(global, 'fetch').mockImplementation(async () =>
      new Response(JSON.stringify({ status_code: 20000, tasks: [{ status_code: 20000, cost: 0.01, result: [] }] })),
    )
    await dataforseoRequest({ path: 'x/live', task: {} })
    await dataforseoRequest({ path: 'x/live', task: {} })
    expect(fetchMock).toHaveBeenCalledTimes(2)
  })
})

describe('timeouts (B3)', () => {
  beforeEach(() => {
    resetSpend()
    vi.stubEnv('DATAFORSEO_USERNAME', 'u')
    vi.stubEnv('DATAFORSEO_PASSWORD', 'p')
  })
  afterEach(() => {
    vi.unstubAllEnvs()
    vi.restoreAllMocks()
  })

  it('uses 120 s for live SERP and AI endpoints, 60 s otherwise', async () => {
    const { defaultTimeoutMs } = await import('./dataforseo-client.js')
    expect(defaultTimeoutMs('serp/google/organic/live/advanced')).toBe(120_000)
    expect(defaultTimeoutMs('ai_optimization/chat_gpt/llm_scraper/live/advanced')).toBe(120_000)
    expect(defaultTimeoutMs('dataforseo_labs/google/ranked_keywords/live')).toBe(60_000)
  })

  it('records a timed-out request as a possibly billed lookup', async () => {
    vi.spyOn(global, 'fetch').mockRejectedValue(Object.assign(new Error('The operation was aborted due to timeout'), { name: 'TimeoutError' }))
    const ctx: ToolContext = { tool: 'rank_tracker_run', site: 'example.com', stateDir: mkdtempSync(join(tmpdir(), 'ga4-to-')), refresh: false, lookups: [] }
    await expect(runWithContext(ctx, () => dataforseoRequest({ path: 'serp/google/organic/live/advanced', task: { keyword: 'k' } }))).rejects.toThrow(/timed out after 120 s/)
    expect(ctx.lookups).toEqual([
      expect.objectContaining({ path: 'serp/google/organic/live/advanced', cost_usd: null, from_cache: false, note: expect.stringMatching(/may still have billed/) }),
    ])
  })
})

function userData(result: Array<Record<string, unknown>>) {
  return new Response(JSON.stringify({ status_code: 20000, tasks: [{ status_code: 20000, cost: 0, result }] }), { status: 200 })
}

describe('price lookup edge cases', () => {
  it('keeps the first path segment even when it is an engine name', () => {
    expect(pricePathFor('news/live/x')).toBe('news/live/x')
    expect(pricePathFor('google/organic/live')).toBe('google/live')
    expect(pricePathFor('serp/bing/news/live')).toBe('serp/live')
  })

  it('sums every leaf of each cost type and ignores unknown cost types', () => {
    const tree = {
      a: {
        priority_normal: [
          { cost_type: 'per_request', cost: 0.01 },
          { cost_type: 'per_request', cost: 0.02 },
          { cost_type: 'per_result', cost: 0.001 },
          { cost_type: 'per_result', cost: 0.002 },
          { cost_type: 'per_minute', cost: 5 },
        ],
      },
    }
    const unit = lookupPrice(tree, 'a')
    expect(unit?.per_request).toBeCloseTo(0.03, 9)
    expect(unit?.per_result).toBeCloseTo(0.003, 9)
  })

  it('treats a leaf list with no leaves as a known $0 price rather than falling back', () => {
    expect(lookupPrice({ serp: { live: { advanced: { priority_normal: [] } } } }, 'serp/live/advanced')).toEqual({ per_request: 0, per_result: 0 })
  })

  it('falls back to built-ins when the node is missing, null, a primitive, or has no priority_normal list', () => {
    const builtin = { per_request: 0.002, per_result: 0 }
    const path = 'serp/google/organic/live/advanced'
    expect(lookupPrice({}, path)).toEqual(builtin)
    expect(lookupPrice({ serp: null }, path)).toEqual(builtin)
    expect(lookupPrice({ serp: 'x' }, path)).toEqual(builtin)
    expect(lookupPrice({ serp: { live: { advanced: {} } } }, path)).toEqual(builtin)
    expect(lookupPrice({ serp: { live: { advanced: { priority_normal: 'free' } } } }, path)).toEqual(builtin)
    expect(lookupPrice({ serp: { live: { advanced: { priority_normal: { cost: 1 } } } } }, path)).toEqual(builtin)
    expect(lookupPrice({ serp: { live: { advanced: null } } }, path)).toEqual(builtin)
  })

  it('prefers the live tree over the built-in price', () => {
    const tree = { serp: { live: { advanced: { priority_normal: [{ cost_type: 'per_request', cost: 0.5 }] } } } }
    expect(lookupPrice(tree, 'serp/google/organic/live/advanced')).toEqual({ per_request: 0.5, per_result: 0 })
  })

  it('does not look up a path the tree only has as a prototype property', () => {
    expect(lookupPrice({}, 'nope/live')).toBeNull()
  })

  it('bills SERP pages by ceil(depth / 10), at least one, default depth 10', () => {
    expect(pagesFor('serp/google/organic/live/advanced', { depth: 10 })).toBe(1)
    expect(pagesFor('serp/google/organic/live/advanced', { depth: 11 })).toBe(2)
    expect(pagesFor('serp/google/organic/live/advanced', { depth: 30 })).toBe(3)
    expect(pagesFor('serp/google/organic/live/advanced', { depth: 0 })).toBe(1)
    expect(pagesFor('serp/google/organic/live/advanced', { depth: -50 })).toBe(1)
    expect(pagesFor('serp/google/organic/live/advanced', { depth: '50' })).toBe(1)
    expect(pagesFor('xserp/live', { depth: 50 })).toBe(1)
  })
})

describe('priceRequests details', () => {
  const unitTree = {
    a: { live: { priority_normal: [{ cost_type: 'per_request', cost: 0.01 }, { cost_type: 'per_result', cost: 0.001 }] } },
    b: { live: { priority_normal: [{ cost_type: 'per_request', cost: 0.1 }] } },
  }

  it('prices per request and per expected result, and reports each line', () => {
    const est = priceRequests([{ path: 'a/live', task: {}, expected_results: 50 }], unitTree)
    expect(est).toEqual({
      total_usd: 0.06,
      requests: 1,
      cached_requests: 0,
      price_source: 'live',
      notes: [],
      lines: [
        {
          endpoint: 'a/live',
          requests: 1,
          cached_requests: 0,
          unit_request_usd: 0.01,
          unit_result_usd: 0.001,
          pages_per_request: 1,
          expected_results_per_request: 50,
          subtotal_usd: 0.06,
        },
      ],
    })
  })

  it('treats a missing expected_results as zero results', () => {
    expect(priceRequests([{ path: 'a/live', task: {} }], unitTree).total_usd).toBe(0.01)
  })

  it('multiplies SERP price by pages but not the per-result part', () => {
    const tree = { serp: { live: { advanced: { priority_normal: [{ cost_type: 'per_request', cost: 0.002 }, { cost_type: 'per_result', cost: 0.001 }] } } } }
    const est = priceRequests([{ path: 'serp/google/organic/live/advanced', task: { depth: 30 }, expected_results: 5 }], tree)
    expect(est.total_usd).toBe(0.011)
  })

  it('keeps separate lines per endpoint in plan order and sums them', () => {
    const est = priceRequests(
      [
        { path: 'b/live', task: {} },
        { path: 'a/live', task: {} },
        { path: 'b/live', task: {} },
      ],
      unitTree,
    )
    expect(est.lines.map((l) => [l.endpoint, l.requests])).toEqual([['b/live', 2], ['a/live', 1]])
    expect(est.requests).toBe(3)
    expect(est.total_usd).toBe(0.21)
  })

  it('counts cached requests per line and in total, at zero cost including surcharge', () => {
    const plan: PlannedRequest[] = [
      { path: 'b/live', task: { k: 1 }, surcharge_usd: 1 },
      { path: 'b/live', task: { k: 2 }, surcharge_usd: 1 },
      { path: 'a/live', task: { k: 3 } },
    ]
    const est = priceRequests(plan, unitTree, (r) => r.task.k !== 3)
    expect(est.cached_requests).toBe(2)
    expect(est.lines[0]).toMatchObject({ requests: 2, cached_requests: 2, subtotal_usd: 0 })
    expect(est.lines[1]).toMatchObject({ requests: 1, cached_requests: 0, subtotal_usd: 0.01 })
    expect(est.total_usd).toBe(0.01)
  })

  it('adds the surcharge to an uncached request', () => {
    expect(priceRequests([{ path: 'b/live', task: {}, surcharge_usd: 0.25 }], unitTree).total_usd).toBe(0.35)
  })

  it('rounds to six decimals so float noise does not leak', () => {
    const tree = { x: { priority_normal: [{ cost_type: 'per_request', cost: 0.1 }] }, y: { priority_normal: [{ cost_type: 'per_request', cost: 0.2 }] } }
    const est = priceRequests([{ path: 'x', task: {} }, { path: 'y', task: {} }], tree)
    expect(est.total_usd).toBe(0.3)
    const tiny = { z: { priority_normal: [{ cost_type: 'per_request', cost: 0.0000004 }] } }
    expect(priceRequests([{ path: 'z', task: {} }], tiny).total_usd).toBe(0)
    const small = { z: { priority_normal: [{ cost_type: 'per_request', cost: 0.0000006 }] } }
    expect(priceRequests([{ path: 'z', task: {} }], small).total_usd).toBe(0.000001)
  })

  it('counts requests to unknown endpoints and names the count in a note', () => {
    const none = priceRequests([{ path: 'a/live', task: {} }], unitTree)
    expect(none.notes).toEqual([])
    const one = priceRequests([{ path: 'a/live', task: {} }, { path: 'mystery/x', task: {} }], unitTree)
    expect(one.notes).toEqual(['1 request(s) hit an endpoint with no known price; they are counted as $0.'])
    const two = priceRequests([{ path: 'mystery/x', task: {} }, { path: 'mystery/x', task: {} }, { path: 'a/live', task: {} }], unitTree)
    expect(two.notes[0]).toMatch(/^2 request\(s\)/)
    expect(two.total_usd).toBe(0.01)
    expect(two.lines[0]).toMatchObject({ unit_request_usd: 0, unit_result_usd: 0, subtotal_usd: 0 })
  })

  it('adds the LLM token allowance and its note only for llm_responses paths', () => {
    const est = priceRequests([{ path: 'ai_optimization/llm_responses/live', task: {} }, { path: 'ai_optimization/llm_responses/live', task: {} }], null)
    expect(est.total_usd).toBe(0.0212)
    expect(est.notes).toEqual(['LLM responses also bill model tokens; each request includes a $0.01 allowance for them.'])
    const cached = priceRequests([{ path: 'ai_optimization/llm_responses/live', task: {} }], null, () => true)
    expect(cached.total_usd).toBe(0)
    expect(cached.notes).toHaveLength(1)
    const other = priceRequests([{ path: 'ai_optimization/llm_scraper/live/advanced', task: {} }], null)
    expect(other.total_usd).toBe(0.004)
    expect(other.notes).toEqual([])
    // the match needs the slashes on both sides
    expect(priceRequests([{ path: 'x/llm_responses', task: {} }], null).notes.join()).not.toMatch(/tokens/)
  })

  it('reports builtin as the price source without a tree, live with one', () => {
    expect(priceRequests([], null).price_source).toBe('builtin')
    expect(priceRequests([], {}).price_source).toBe('live')
    expect(priceRequests([], null)).toMatchObject({ total_usd: 0, requests: 0, cached_requests: 0, lines: [] })
  })

  it('treats every request as uncached by default', () => {
    expect(priceRequests([{ path: 'b/live', task: {} }], unitTree).cached_requests).toBe(0)
  })
})

describe('live price list and balance', () => {
  const plan: PlannedRequest[] = [{ path: 'serp/google/organic/live/advanced', task: { keyword: 'k' } }]
  const bigTree = { serp: { live: { advanced: { priority_normal: [{ cost_type: 'per_request', cost: 0.5 }] } } } }

  beforeEach(() => {
    resetPriceCache()
    resetSpend()
    vi.stubEnv('DATAFORSEO_USERNAME', 'u')
    vi.stubEnv('DATAFORSEO_PASSWORD', 'p')
    vi.useFakeTimers({ toFake: ['Date'] })
    vi.setSystemTime(new Date('2026-01-01T00:00:00Z'))
  })
  afterEach(() => {
    vi.useRealTimers()
    vi.unstubAllEnvs()
    vi.restoreAllMocks()
  })

  it('reads the price tree and balance from the free user_data endpoint', async () => {
    const fetchMock = vi.spyOn(global, 'fetch').mockImplementation(async () => userData([{ money: { balance: 7.5 }, price: bigTree }]))
    const est = await estimatePlan(plan)
    expect(est).toMatchObject({ total_usd: 0.5, balance_usd: 7.5, price_source: 'live' })
    expect(String(fetchMock.mock.calls[0]![0])).toBe('https://api.dataforseo.com/v3/appendix/user_data')
    expect(fetchMock.mock.calls[0]![1]).toMatchObject({ method: 'GET' })
  })

  it('reuses the price list for under 10 minutes and re-reads it at exactly 10', async () => {
    const fetchMock = vi.spyOn(global, 'fetch').mockImplementation(async () => userData([{ money: { balance: 1 }, price: bigTree }]))
    await estimatePlan(plan)
    vi.setSystemTime(new Date('2026-01-01T00:09:59.999Z'))
    await estimatePlan(plan)
    expect(fetchMock).toHaveBeenCalledTimes(1)
    vi.setSystemTime(new Date('2026-01-01T00:10:00.000Z'))
    await estimatePlan(plan)
    expect(fetchMock).toHaveBeenCalledTimes(2)
    vi.setSystemTime(new Date('2026-01-01T00:25:00.000Z'))
    await estimatePlan(plan)
    expect(fetchMock).toHaveBeenCalledTimes(3)
  })

  it('serves the cached balance too, and a fresh read updates both', async () => {
    let balance = 5
    let cost = 0.5
    const fetchMock = vi.spyOn(global, 'fetch').mockImplementation(async () =>
      userData([{ money: { balance }, price: { serp: { live: { advanced: { priority_normal: [{ cost_type: 'per_request', cost }] } } } } }]),
    )
    expect(await estimatePlan(plan)).toMatchObject({ balance_usd: 5, total_usd: 0.5 })
    balance = 9
    cost = 0.7
    expect(await estimatePlan(plan)).toMatchObject({ balance_usd: 5, total_usd: 0.5 })
    expect(fetchMock).toHaveBeenCalledTimes(1)
    vi.setSystemTime(new Date('2026-01-01T00:11:00Z'))
    expect(await estimatePlan(plan)).toMatchObject({ balance_usd: 9, total_usd: 0.7 })
  })

  it('a real run always reads a fresh balance, an estimate_only run may use the cache', async () => {
    let balance = 10
    const fetchMock = vi.spyOn(global, 'fetch').mockImplementation(async () => userData([{ money: { balance }, price: bigTree }]))
    await gatePaidRun(plan, { max_cost_usd: 5, estimate_only: true })
    expect(fetchMock).toHaveBeenCalledTimes(1)
    await gatePaidRun(plan, { max_cost_usd: 5, estimate_only: true })
    expect(fetchMock).toHaveBeenCalledTimes(1)
    balance = 0.1
    const out = await gatePaidRun(plan, { max_cost_usd: 5, estimate_only: false })
    expect(fetchMock).toHaveBeenCalledTimes(2)
    expect(out).toMatchObject({ proceed: false, output: { success: false, error: { code: 'QUOTA_EXCEEDED' } } })
    // the fresh read also refreshed the cached balance
    const again = await gatePaidRun(plan, { max_cost_usd: 5, estimate_only: true })
    expect(fetchMock).toHaveBeenCalledTimes(2)
    expect(again).toMatchObject({ output: { balance_usd: 0.1, would_run: false } })
  })

  it('does not keep a response that has no price tree, and prices from built-ins', async () => {
    const fetchMock = vi.spyOn(global, 'fetch').mockImplementation(async () => userData([{ money: { balance: 3 } }]))
    const est = await estimatePlan(plan)
    expect(est).toMatchObject({ price_source: 'builtin', total_usd: 0.002, balance_usd: 3 })
    await estimatePlan(plan)
    expect(fetchMock).toHaveBeenCalledTimes(2)
  })

  it('survives an empty result list and a null price', async () => {
    vi.spyOn(global, 'fetch').mockImplementation(async () => userData([]))
    expect(await estimatePlan(plan)).toMatchObject({ price_source: 'builtin', balance_usd: null })
    vi.spyOn(global, 'fetch').mockImplementation(async () => userData([{ price: null, money: null }]))
    expect(await estimatePlan(plan)).toMatchObject({ price_source: 'builtin', balance_usd: null })
  })

  it('reads a zero balance as a number and ignores a non-numeric one', async () => {
    vi.spyOn(global, 'fetch').mockImplementation(async () => userData([{ money: { balance: 0 }, price: bigTree }]))
    expect((await estimatePlan(plan)).balance_usd).toBe(0)
    resetPriceCache()
    vi.spyOn(global, 'fetch').mockImplementation(async () => userData([{ money: { balance: '12' }, price: bigTree }]))
    expect((await estimatePlan(plan)).balance_usd).toBeNull()
    resetPriceCache()
    vi.spyOn(global, 'fetch').mockImplementation(async () => userData([{ money: {}, price: bigTree }]))
    expect((await estimatePlan(plan)).balance_usd).toBeNull()
    resetPriceCache()
    vi.spyOn(global, 'fetch').mockImplementation(async () => userData([{ price: bigTree }]))
    expect(await estimatePlan(plan)).toMatchObject({ price_source: 'live', balance_usd: null })
  })

  it('falls back to built-in prices and no balance when the price list cannot be read', async () => {
    vi.spyOn(global, 'fetch').mockImplementation(async () => new Response('boom', { status: 500 }))
    expect(await estimatePlan(plan)).toMatchObject({ price_source: 'builtin', balance_usd: null, total_usd: 0.002 })
    vi.spyOn(global, 'fetch').mockRejectedValue(new TypeError('network down'))
    expect(await estimatePlan(plan)).toMatchObject({ price_source: 'builtin', balance_usd: null })
    const out = await gatePaidRun(plan, { max_cost_usd: 1, estimate_only: false })
    expect(out).toMatchObject({ proceed: true, balance_usd: null, estimate: { total_usd: 0.002, price_source: 'builtin' } })
  })

  it('rejects bad credentials instead of falling back to guessed prices', async () => {
    vi.spyOn(global, 'fetch').mockImplementation(async () => new Response('no', { status: 401 }))
    await expect(estimatePlan(plan)).rejects.toMatchObject({ code: 'AUTH_DENIED' })
    const out = await gatePaidRun(plan, { max_cost_usd: 1, estimate_only: false })
    expect(out).toMatchObject({ proceed: false, output: { success: false, error: { code: 'AUTH_DENIED' } } })
    vi.unstubAllEnvs()
    vi.stubEnv('DATAFORSEO_USERNAME', '')
    vi.stubEnv('DATAFORSEO_PASSWORD', '')
    const missing = await gatePaidRun(plan, { max_cost_usd: 1, estimate_only: true })
    expect(missing).toMatchObject({ proceed: false, output: { success: false, error: { code: 'AUTH_DENIED' } } })
  })
})

describe('gate decisions', () => {
  const plan: PlannedRequest[] = [{ path: 'b/live', task: { k: 1 } }]
  const tree = { b: { live: { priority_normal: [{ cost_type: 'per_request', cost: 0.25 }] } } }

  beforeEach(() => {
    resetPriceCache()
    resetSpend()
    vi.stubEnv('DATAFORSEO_USERNAME', 'u')
    vi.stubEnv('DATAFORSEO_PASSWORD', 'p')
  })
  afterEach(() => {
    vi.unstubAllEnvs()
    vi.restoreAllMocks()
  })
  function mockUser(balance: number | undefined) {
    vi.spyOn(global, 'fetch').mockImplementation(async () => userData([{ ...(balance === undefined ? {} : { money: { balance } }), price: tree }]))
  }

  it('lets a run through when the cost equals the cap and the balance equals the cost', async () => {
    mockUser(0.25)
    const out = await gatePaidRun(plan, { max_cost_usd: 0.25, estimate_only: false })
    expect(out).toMatchObject({ proceed: true, balance_usd: 0.25, estimate: { total_usd: 0.25 } })
  })

  it('refuses just above the cap with a message and a hint carrying the estimate lines', async () => {
    mockUser(100)
    const out = await gatePaidRun(plan, { max_cost_usd: 0.24, estimate_only: false })
    if (out.proceed) throw new Error('expected a refusal')
    const failure = out.output as { success: boolean; error: { code: string; message: string; hint: string } }
    expect(failure.success).toBe(false)
    expect(failure.error.code).toBe('INVALID_INPUT')
    expect(failure.error.message).toBe('Estimated cost $0.25 exceeds max_cost_usd $0.24.')
    expect(failure.error.hint).toMatch(/^Raise max_cost_usd, or reduce keywords\/prompts\/models\/depth\./)
    expect(failure.error.hint).toContain(' Estimate: [{"endpoint":"b/live","requests":1')
    expect(failure.error.hint).toContain('"subtotal_usd":0.25')
  })

  it('refuses when the balance is below the cost, naming both amounts', async () => {
    mockUser(0.2)
    const out = await gatePaidRun(plan, { max_cost_usd: 1, estimate_only: false })
    if (out.proceed) throw new Error('expected a refusal')
    const failure = out.output as { error: { code: string; message: string; hint: string } }
    expect(failure.error.code).toBe('QUOTA_EXCEEDED')
    expect(failure.error.message).toBe('DataForSEO balance $0.2 is below the estimated cost $0.25.')
    expect(failure.error.hint).toMatch(/^Top up the DataForSEO account or reduce the request\. Estimate: \[/)
  })

  it('the cost cap is checked before the balance', async () => {
    mockUser(0)
    const out = await gatePaidRun(plan, { max_cost_usd: 0.1, estimate_only: false })
    expect(out).toMatchObject({ proceed: false, output: { error: { code: 'INVALID_INPUT' } } })
  })

  it('does not block on balance when the balance is unknown', async () => {
    mockUser(undefined)
    const out = await gatePaidRun(plan, { max_cost_usd: 1, estimate_only: false })
    expect(out).toMatchObject({ proceed: true, balance_usd: null })
  })

  it('skips the balance check when the estimate is $0 (everything cached)', async () => {
    mockUser(0)
    const out = await gatePaidRun(plan, { max_cost_usd: 0, estimate_only: false })
    expect(out).toMatchObject({ proceed: false, output: { error: { code: 'INVALID_INPUT' } } })
    const dir = mkdtempSync(join(tmpdir(), 'ga4-gate-'))
    writeCache(dir, 'example.com', cacheKey('POST', 'b/live', { k: 1 }), { path: 'b/live', task: { k: 1 }, items: [], cost_usd: 0.25 }, 3_600_000)
    const free = await runWithContext({ tool: 't', site: 'example.com', stateDir: dir, refresh: false, lookups: [] }, () =>
      gatePaidRun(plan, { max_cost_usd: 0, estimate_only: false }),
    )
    expect(free).toMatchObject({ proceed: true, balance_usd: 0, estimate: { total_usd: 0, cached_requests: 1 } })
  })

  it('lets a fully cached run through even on an overdrawn account', async () => {
    mockUser(-1)
    const dir = mkdtempSync(join(tmpdir(), 'ga4-gate-'))
    writeCache(dir, 'example.com', cacheKey('POST', 'b/live', { k: 1 }), { path: 'b/live', task: { k: 1 }, items: [], cost_usd: 0.25 }, 3_600_000)
    const free = await runWithContext({ tool: 't', site: 'example.com', stateDir: dir, refresh: false, lookups: [] }, () =>
      gatePaidRun(plan, { max_cost_usd: 1, estimate_only: false }),
    )
    expect(free).toMatchObject({ proceed: true, balance_usd: -1, estimate: { total_usd: 0 } })
  })

  it('estimate_only reports the decision without a failure shape', async () => {
    mockUser(0.2)
    const blocked = await gatePaidRun(plan, { max_cost_usd: 1, estimate_only: true })
    expect(blocked).toMatchObject({
      proceed: false,
      output: {
        success: true,
        estimate_only: true,
        balance_usd: 0.2,
        max_cost_usd: 1,
        would_run: false,
        blocked_reason: 'DataForSEO balance $0.2 is below the estimated cost $0.25.',
        estimate: { total_usd: 0.25, requests: 1 },
      },
    })
    resetPriceCache()
    mockUser(5)
    const ok = await gatePaidRun(plan, { max_cost_usd: 1, estimate_only: true })
    expect(ok).toMatchObject({ output: { would_run: true, blocked_reason: null } })
  })

  it('honours cached lookups only inside a context that is not refreshing and has the cache on', async () => {
    mockUser(10)
    const dir = mkdtempSync(join(tmpdir(), 'ga4-gate-'))
    writeCache(dir, 'example.com', cacheKey('POST', 'b/live', { k: 1 }), { path: 'b/live', task: { k: 1 }, items: [], cost_usd: 0.25 }, 3_600_000)
    const run = (refresh: boolean, site: string | null = 'example.com') =>
      runWithContext({ tool: 't', site, stateDir: dir, refresh, lookups: [] }, () => estimatePlan(plan))
    expect(await run(false)).toMatchObject({ total_usd: 0, cached_requests: 1 })
    expect(await run(true)).toMatchObject({ total_usd: 0.25, cached_requests: 0 })
    expect(await run(false, 'other.com')).toMatchObject({ total_usd: 0.25, cached_requests: 0 })
    expect(await estimatePlan(plan)).toMatchObject({ total_usd: 0.25, cached_requests: 0 })
    vi.stubEnv('GA4M_CACHE', 'off')
    expect(await run(false)).toMatchObject({ total_usd: 0.25, cached_requests: 0 })
  })
})

describe('gate schema fragments', () => {
  it('advertises the three gate inputs with their defaults', () => {
    const props = gateSchemaProperties(0.5) as Record<string, { type: string; default: unknown; description: string }>
    expect(Object.keys(props)).toEqual(['max_cost_usd', 'estimate_only', 'refresh_cache'])
    expect(props.max_cost_usd).toMatchObject({ type: 'number', default: 0.5 })
    expect(props.max_cost_usd!.description).toContain('(default 0.5)')
    expect(props.estimate_only).toMatchObject({ type: 'boolean', default: false })
    expect(props.refresh_cache).toMatchObject({ type: 'boolean', default: false })
  })

  it('validates and defaults the zod shape', () => {
    const schema = z.object(gateZodShape(0.25))
    expect(schema.parse({})).toEqual({ max_cost_usd: 0.25, estimate_only: false, refresh_cache: false })
    expect(schema.parse({ max_cost_usd: 0, estimate_only: true, refresh_cache: true })).toEqual({ max_cost_usd: 0, estimate_only: true, refresh_cache: true })
    expect(schema.parse({ max_cost_usd: 100 }).max_cost_usd).toBe(100)
    expect(schema.safeParse({ max_cost_usd: -0.01 }).success).toBe(false)
    expect(schema.safeParse({ max_cost_usd: 100.01 }).success).toBe(false)
    expect(schema.safeParse({ estimate_only: 'yes' }).success).toBe(false)
  })
})

describe('built-in fallback prices', () => {
  it.each([
    ['serp/google/organic/live/advanced', 0.002, 0],
    ['serp/google/organic/live/regular', 0.002, 0],
    ['ai_optimization/chat_gpt/llm_scraper/live/advanced', 0.004, 0],
    ['ai_optimization/claude/llm_responses/live', 0.0006, 0],
    ['ai_optimization/llm_mentions/search/live', 0.1, 0.001],
    ['ai_optimization/ai_keyword_data/keywords_search_volume/live', 0.01, 0.0001],
    ['dataforseo_labs/google/serp_competitors/live', 0.012, 0.00012],
    ['dataforseo_labs/google/domain_rank_overview/live', 0.012, 0.00012],
    ['dataforseo_labs/google/relevant_pages/live', 0.012, 0.00012],
    ['dataforseo_labs/google/keywords_for_site/live', 0.012, 0.00012],
    ['dataforseo_labs/google/keyword_suggestions/live', 0.012, 0.00012],
    ['dataforseo_labs/google/ranked_keywords/live', 0.012, 0.00012],
    ['keywords_data/google_ads/search_volume/live', 0.09, 0],
  ])('%s costs %d per request and %d per result', (path, perRequest, perResult) => {
    expect(lookupPrice(null, path)).toEqual({ per_request: perRequest, per_result: perResult })
  })
})
