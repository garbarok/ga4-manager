import { describe, expect, it } from 'vitest'
import { cliOutputError, parseCliJSON } from './cli-json.js'
import { ErrorCode, ToolError } from './errors.js'

function thrown(fn: () => unknown): ToolError {
  try {
    fn()
  } catch (err) {
    if (err instanceof ToolError) return err
    throw err
  }
  throw new Error('expected a ToolError')
}

describe('parseCliJSON', () => {
  it('returns the parsed object', () => {
    expect(parseCliJSON('{"command":"gsc_decay","results":[]}', 'gsc_decay')).toEqual({ command: 'gsc_decay', results: [] })
  })

  it.each([
    ['', 'not JSON: (empty)'],
    ['   \n', 'not JSON: (empty)'],
    ['WARN something\n{"a":1}', 'not JSON: "WARN something'],
    ['[1,2]', 'JSON but not an object'],
    ['null', 'JSON but not an object'],
    ['"text"', 'JSON but not an object'],
  ])('rejects %j as CLI_FAILED', (stdout, detail) => {
    const err = thrown(() => parseCliJSON(stdout, 'gsc_decay'))
    expect(err.code).toBe(ErrorCode.CLI_FAILED)
    expect(err.message).toContain('ga4 gsc_decay: ')
    expect(err.message).toContain(detail)
    expect(err.hint).toMatch(/server_info/)
  })

  it('quotes short output whole and truncates only past 200 characters', () => {
    expect(thrown(() => parseCliJSON('oops', 'gsc_health')).message).toBe('ga4 gsc_health: output is not JSON: "oops"')
    expect(thrown(() => parseCliJSON('y'.repeat(200), 'gsc_health')).message).toBe(`ga4 gsc_health: output is not JSON: "${'y'.repeat(200)}"`)
    expect(thrown(() => parseCliJSON('y'.repeat(201), 'gsc_health')).message).toBe(`ga4 gsc_health: output is not JSON: "${'y'.repeat(200)}…"`)
  })

  it('truncates long output in the message', () => {
    const err = thrown(() => parseCliJSON('x'.repeat(500), 'gsc_health'))
    expect(err.message).toContain(`${'x'.repeat(200)}…`)
    expect(err.message).not.toContain('x'.repeat(201))
  })

  it('cliOutputError names the command', () => {
    const err = cliOutputError('gsc_health', 'missing results')
    expect(err).toBeInstanceOf(ToolError)
    expect(err.message).toBe('ga4 gsc_health: missing results')
  })
})
