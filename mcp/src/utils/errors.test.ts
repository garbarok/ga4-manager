import { describe, it, expect } from 'vitest'
import { errorCodeForStatus, ErrorCode, ToolError, errorResult, toolErrorToFailure, cleanStderr, stderrMessage, cliFailure } from './errors.js'

describe('errorCodeForStatus', () => {
  it.each([
    [400, ErrorCode.INVALID_INPUT],
    [401, ErrorCode.AUTH_DENIED],
    [403, ErrorCode.AUTH_DENIED],
    [404, ErrorCode.NOT_FOUND],
    [422, ErrorCode.INVALID_INPUT],
    [429, ErrorCode.QUOTA_EXCEEDED],
    [499, ErrorCode.INVALID_INPUT],
    [500, ErrorCode.UPSTREAM_5XX],
    [503, ErrorCode.UPSTREAM_5XX],
    [399, ErrorCode.UPSTREAM_5XX],
    [200, ErrorCode.UPSTREAM_5XX],
  ])('maps HTTP %i to %s', (status, code) => {
    expect(errorCodeForStatus(status)).toBe(code)
  })
})

describe('ToolError and failure results', () => {
  it('carries code, message and hint', () => {
    const err = new ToolError(ErrorCode.NOT_FOUND, 'gone', 'look elsewhere')
    expect(err).toBeInstanceOf(Error)
    expect(err.name).toBe('ToolError')
    expect(err.message).toBe('gone')
    expect(err.code).toBe(ErrorCode.NOT_FOUND)
    expect(err.hint).toBe('look elsewhere')
  })

  it('omits the hint key when none is given, and keeps an empty-string hint', () => {
    expect(errorResult(ErrorCode.INVALID_INPUT, 'bad')).toStrictEqual({ success: false, error: { code: 'INVALID_INPUT', message: 'bad' } })
    expect(errorResult(ErrorCode.INVALID_INPUT, 'bad', 'fix')).toStrictEqual({ success: false, error: { code: 'INVALID_INPUT', message: 'bad', hint: 'fix' } })
    expect(errorResult(ErrorCode.INVALID_INPUT, 'bad', '').error).toHaveProperty('hint', '')
  })

  it('converts a ToolError to the shared failure shape', () => {
    expect(toolErrorToFailure(new ToolError(ErrorCode.QUOTA_EXCEEDED, 'slow down', 'wait'))).toStrictEqual({
      success: false,
      error: { code: 'QUOTA_EXCEEDED', message: 'slow down', hint: 'wait' },
    })
    expect(toolErrorToFailure(new ToolError(ErrorCode.AUTH_DENIED, 'no'))).toStrictEqual({ success: false, error: { code: 'AUTH_DENIED', message: 'no' } })
  })
})

describe('cleanStderr', () => {
  it('drops progress log lines in both formats and levels, keeping the rest in order', () => {
    const stderr = [
      '2026/01/02 03:04:05 INFO starting',
      '2026/01/02 03:04:05 DEBUG detail',
      '2026/01/02 03:04:05 WARN careful',
      'time=2026-01-02T03:04:05Z level=INFO msg=x',
      'time=2026-01-02T03:04:05Z level=DEBUG msg=x',
      'time=2026-01-02T03:04:05Z level=WARN msg=x',
      '  2026/01/02 03:04:05 INFO indented log',
      'real failure',
      'second line',
    ].join('\n')
    expect(cleanStderr(stderr)).toBe('real failure\nsecond line')
  })

  it('keeps lines that only look like logs', () => {
    const lines = [
      '2026/01/02 03:04:05 ERROR kept',
      '2026/01/02 03:04:05 INFOX kept',
      'x 2026/01/02 03:04:05 INFO kept',
      'xtime=a level=INFO kept',
      'time= level=INFO kept',
      '26/01/02 03:04:05 INFO kept',
      '2026/01/02 03:04:05  INFO kept',
      'time=a level=ERROR kept',
      'time=a level=INFOX kept',
    ]
    expect(cleanStderr(lines.join('\n')).split('\n')).toEqual(lines)
  })

  it('stops at the cobra usage block, but only on a bare "Usage:" line', () => {
    expect(cleanStderr('Error: boom\nUsage:\n  ga4 foo [flags]\nFlags:\n  -h')).toBe('Error: boom')
    expect(cleanStderr('Error: boom\nUsage:   \n  ga4 foo')).toBe('Error: boom')
    expect(cleanStderr('Usage: ga4 foo\nmore')).toBe('Usage: ga4 foo\nmore')
    expect(cleanStderr('  Usage:\nmore')).toBe('Usage:\nmore')
    expect(cleanStderr('xUsage:\nmore')).toBe('xUsage:\nmore')
    expect(cleanStderr('Usage:x\nmore')).toBe('Usage:x\nmore')
  })

  it('trims the result', () => {
    expect(cleanStderr('\n\n  hello  \n\n')).toBe('hello')
  })

  it('truncates past max with an ellipsis, 2000 by default', () => {
    expect(cleanStderr('abcdef', 6)).toBe('abcdef')
    expect(cleanStderr('abcdefg', 6)).toBe('abcdef…')
    expect(cleanStderr('a'.repeat(2000))).toBe('a'.repeat(2000))
    expect(cleanStderr('a'.repeat(2001))).toBe(`${'a'.repeat(2000)}…`)
  })
})

describe('stderrMessage', () => {
  it('takes a Google API error and strips the trailing reason word', () => {
    expect(stderrMessage('noise\ngoogleapi: Error 403: The caller does not have permission, forbidden')).toBe('googleapi: Error 403: The caller does not have permission')
    expect(stderrMessage('googleapi: Error 403: denied,forbidden')).toBe('googleapi: Error 403: denied')
    expect(stderrMessage('googleapi: Error 400: bad request, two words')).toBe('googleapi: Error 400: bad request, two words')
    expect(stderrMessage('googleapi: Error 404: nope')).toBe('googleapi: Error 404: nope')
  })

  it('stops the API message at a quote and finds it mid-line', () => {
    expect(stderrMessage('failed: googleapi: Error 500: backend broke"details" more')).toBe('googleapi: Error 500: backend broke')
    expect(stderrMessage('googleapi: Error 500: x "d"')).toBe('googleapi: Error 500: x')
  })

  it('ignores malformed API errors', () => {
    expect(stderrMessage('googleapi: Error 40: short')).toBe('googleapi: Error 40: short')
    expect(stderrMessage('googleapi: Error 403 no colon')).toBe('googleapi: Error 403 no colon')
  })

  it('prefers the API error over an Error: line', () => {
    expect(stderrMessage('Error: wrapper\ngoogleapi: Error 403: inner')).toBe('googleapi: Error 403: inner')
  })

  it('uses the first Error: or cross-mark line, with the prefix removed', () => {
    expect(stderrMessage('info\nError: first\nError: second')).toBe('first')
    expect(stderrMessage('✗Failed to list')).toBe('Failed to list')
    expect(stderrMessage('info\n✗ Error: failed')).toBe('failed')
    expect(stderrMessage('✗ conv_a: API error occurred\nlast')).toBe('conv_a: API error occurred')
    expect(stderrMessage('Error occurred')).toBe('Error occurred')
    expect(stderrMessage('Errors found\nlast')).toBe('last')
    expect(stderrMessage('an Error: inline\nlast')).toBe('last')
    expect(stderrMessage('Error:   spaced')).toBe('spaced')
  })

  it('prefers an Error: line over a structured ERROR log', () => {
    expect(stderrMessage('time=a level=ERROR msg=log\nError: plain')).toBe('plain')
  })

  it('falls back to a structured ERROR log, then to the last non-log line', () => {
    expect(stderrMessage('time=a level=ERROR msg="boom"')).toBe('msg="boom"')
    expect(stderrMessage('prefix ERROR   spaced')).toBe('spaced')
    expect(stderrMessage('an ERRORS line\nlast')).toBe('last')
    expect(stderrMessage('first\nlast one\n2026/01/02 03:04:05 INFO log')).toBe('last one')
    expect(stderrMessage('  padded  ')).toBe('padded')
  })

  it('says there is no output when nothing is left', () => {
    expect(stderrMessage('')).toBe('no error output')
    expect(stderrMessage('  \n\n  ')).toBe('no error output')
    expect(stderrMessage('2026/01/02 03:04:05 INFO only logs\ntime=a level=WARN x')).toBe('no error output')
  })
})

describe('cliFailure', () => {
  const run = (stderr: string, stdout = '', exitCode = 1) => ({ exitCode, stdout, stderr, duration: 5 })

  it('wraps the reason with the tool name and returns cleaned details', () => {
    const out = cliFailure(run('2026/01/02 03:04:05 INFO go\nsomething odd', '', 7), 'my_tool')
    expect(out).toStrictEqual({
      success: false,
      error: { code: 'CLI_FAILED', message: 'my_tool: something odd' },
      details: { exitCode: 7, stderr: 'something odd' },
    })
  })

  it('reads stdout when stderr is empty, and reports no output when both are', () => {
    expect(cliFailure(run('', 'Error: from stdout'), 't').error.message).toBe('t: from stdout')
    expect(cliFailure(run('Error: from stderr', 'Error: from stdout'), 't').error.message).toBe('t: from stderr')
    expect(cliFailure(run(''), 't')).toMatchObject({ error: { code: 'CLI_FAILED', message: 't: no error output' }, details: { stderr: '' } })
  })

  it('classifies by Google API status', () => {
    expect(cliFailure(run('googleapi: Error 403: nope, forbidden'), 't').error).toMatchObject({ code: 'AUTH_DENIED', message: 't: googleapi: Error 403: nope' })
    expect(cliFailure(run('googleapi: Error 403: nope'), 't').error.hint).toMatch(/service account.*Viewer.*PERMISSIONS\.md/)
    expect(cliFailure(run('googleapi: Error 401: x'), 't').error.code).toBe('AUTH_DENIED')
    expect(cliFailure(run('googleapi: Error 404: x'), 't').error).toStrictEqual({ code: 'NOT_FOUND', message: 't: googleapi: Error 404: x' })
    expect(cliFailure(run('googleapi: Error 400: x'), 't').error.code).toBe('INVALID_INPUT')
    expect(cliFailure(run('googleapi: Error 503: x'), 't').error).toStrictEqual({ code: 'UPSTREAM_5XX', message: 't: googleapi: Error 503: x' })
    const quota = cliFailure(run('googleapi: Error 429: x'), 't').error
    expect(quota.code).toBe('QUOTA_EXCEEDED')
    expect(quota.hint).toBe('Quota exceeded: wait for the reset (midnight Pacific Time) or lower the request volume.')
  })

  it('classifies by "HTTP nnn", with the Google API status taking precedence', () => {
    expect(cliFailure(run('request failed: HTTP 429'), 't').error.code).toBe('QUOTA_EXCEEDED')
    expect(cliFailure(run('request failed: HTTP 502'), 't').error.code).toBe('UPSTREAM_5XX')
    expect(cliFailure(run('HTTP 500 then googleapi: Error 404: x'), 't').error.code).toBe('NOT_FOUND')
    expect(cliFailure(run('HTTP 42 invalid'), 't').error.code).toBe('INVALID_INPUT')
  })

  it.each([
    'The caller does not have permission',
    'Insufficient permission here',
    'permission denied',
    'Access Denied',
    'request FORBIDDEN',
  ])('maps "%s" to AUTH_DENIED with the access hint', (text) => {
    const err = cliFailure(run(text), 't').error
    expect(err.code).toBe('AUTH_DENIED')
    expect(err.hint).toMatch(/^The credential has no access to this resource\./)
  })

  it.each([
    'GOOGLE_APPLICATION_CREDENTIALS is not set',
    'credentials not found',
    'could not find default credentials',
    'oauth2: invalid_grant',
    'request was unauthenticated',
    'token expired',
  ])('maps "%s" to AUTH_DENIED with the credentials hint', (text) => {
    const err = cliFailure(run(text), 't').error
    expect(err.code).toBe('AUTH_DENIED')
    expect(err.hint).toMatch(/^Set GOOGLE_APPLICATION_CREDENTIALS to a service-account key/)
  })

  it('maps a quota message without a status to QUOTA_EXCEEDED with no hint', () => {
    expect(cliFailure(run('Daily Quota reached'), 't').error).toStrictEqual({ code: 'QUOTA_EXCEEDED', message: 't: Daily Quota reached' })
  })

  it.each(['config not found: x.yaml', 'open x: no such file or directory', 'property not found'])('maps "%s" to NOT_FOUND', (text) => {
    const err = cliFailure(run(text), 't').error
    expect(err.code).toBe('NOT_FOUND')
    expect(err).not.toHaveProperty('hint')
  })

  it.each(['invalid value', 'unknown flag: --x', 'required flag(s) "a" not set', 'value must be positive', 'validation failed'])('maps "%s" to INVALID_INPUT', (text) => {
    const err = cliFailure(run(text), 't').error
    expect(err.code).toBe('INVALID_INPUT')
    expect(err).not.toHaveProperty('hint')
  })

  it('applies the branches in priority order', () => {
    expect(cliFailure(run('quota exceeded: forbidden'), 't').error.code).toBe('AUTH_DENIED')
    expect(cliFailure(run('token expired and permission denied'), 't').error.hint).toMatch(/^The credential has no access/)
    expect(cliFailure(run('quota not found'), 't').error.code).toBe('QUOTA_EXCEEDED')
    expect(cliFailure(run('not found, invalid'), 't').error.code).toBe('NOT_FOUND')
    expect(cliFailure(run('something else entirely'), 't').error).toStrictEqual({ code: 'CLI_FAILED', message: 't: something else entirely' })
  })

  it('matches case-insensitively but reports the original message', () => {
    expect(cliFailure(run('FORBIDDEN access'), 't').error.message).toBe('t: FORBIDDEN access')
  })
})
