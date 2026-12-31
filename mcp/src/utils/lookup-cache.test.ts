import { describe, it, expect } from 'vitest'
import { cacheTtlMs, cacheEnabled } from './lookup-cache.js'

const H = 3_600_000

describe('lookup cache TTL', () => {
  it.each([
    ['serp/google/organic/live/advanced', 6 * H],
    ['ai_optimization/chat_gpt/llm_responses/live', 7 * 24 * H],
    ['serp/google/ai_mode/live/advanced', 7 * 24 * H],
    ['dataforseo_labs/google/ranked_keywords/live', 24 * H],
    ['backlinks/summary/live', 24 * H],
  ])('%s -> %i ms', (path, ttl) => {
    expect(cacheTtlMs(path, {})).toBe(ttl)
  })

  it('GA4M_CACHE_TTL_HOURS overrides every TTL; GA4M_CACHE=off disables', () => {
    expect(cacheTtlMs('serp/google/organic/live/advanced', { GA4M_CACHE_TTL_HOURS: '1' })).toBe(H)
    expect(cacheEnabled({ GA4M_CACHE: 'OFF' })).toBe(false)
    expect(cacheEnabled({})).toBe(true)
  })
})
