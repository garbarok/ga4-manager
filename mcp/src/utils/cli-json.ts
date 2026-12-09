import { ErrorCode, ToolError } from './errors.js'

/**
 * Parse the JSON envelope a `ga4 ... --format json` command writes to stdout.
 *
 * The CLI's stdout is untrusted input here: a stray warning line, a crash
 * mid-write or a format change must reach the agent as a CLI_FAILED error that
 * says what happened, not as a bare "Unexpected end of JSON input".
 */
export function parseCliJSON(stdout: string, command: string): Record<string, unknown> {
  let parsed: unknown
  try {
    parsed = JSON.parse(stdout)
  } catch {
    throw cliOutputError(command, `output is not JSON: ${preview(stdout)}`)
  }
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
    throw cliOutputError(command, `output is JSON but not an object: ${preview(stdout)}`)
  }
  return parsed as Record<string, unknown>
}

/** A CLI_FAILED error for output that does not match the expected envelope. */
export function cliOutputError(command: string, detail: string): ToolError {
  return new ToolError(
    ErrorCode.CLI_FAILED,
    `ga4 ${command}: ${detail}`,
    'The MCP server and the ga4 binary may be different versions; check with server_info, or run the same ga4 command in a terminal.',
  )
}

function preview(s: string): string {
  const t = s.trim()
  if (!t) return '(empty)'
  return JSON.stringify(t.length > 200 ? `${t.slice(0, 200)}…` : t)
}
