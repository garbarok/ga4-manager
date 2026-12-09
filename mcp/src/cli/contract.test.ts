import { readFileSync } from 'fs'
import { dirname, join } from 'path'
import { fileURLToPath } from 'url'
import { describe, expect, it } from 'vitest'
import { SPECS } from '../registry.js'
import type { CLIExecutor } from './executor.js'
import type { CliToolSpec } from '../tool-spec.js'
import { buildMonitorUrlsArgs, gscMonitorUrlsSpec } from '../tools/gsc-monitor.js'
import { resolveConfigs } from '../utils/config-resolve.js'
import { sampleInputs, type AnySchema } from './sample-input.test.helper.js'

/**
 * Contract test between the MCP server and the Go CLI it runs.
 *
 * testdata/cli-surface.json is a golden file written by the Go test
 * TestCLISurfaceGolden (cmd/cli_surface_test.go): every `ga4` command path and
 * the flags it accepts. Here every argv the server can build is checked
 * against it, so renaming a Go flag or command fails CI instead of failing
 * users at run time with "unknown flag".
 *
 * Inputs come from sampleInputs (sample-input.test.helper.ts), so the
 * conditional branches in each buildArgs are exercised.
 */

interface SurfaceFlag {
  type: string
  shorthand?: string
}
type Surface = Record<string, { flags: Record<string, SurfaceFlag> }>

const here = dirname(fileURLToPath(import.meta.url))
const surface: Surface = JSON.parse(readFileSync(join(here, '../../../testdata/cli-surface.json'), 'utf8'))

/** Root-level flags cobra adds to `ga4` itself. */
const ROOT_FLAGS = new Set(['--version', '-v', '--help', '-h'])

/** Returns the problems with one argv, or [] when the CLI accepts its shape. */
function checkArgv(argv: string[]): string[] {
  const [first = ''] = argv
  if (argv.length === 1 && ROOT_FLAGS.has(first)) return []

  // Longest command path that the argv starts with.
  let path = ''
  let i = 0
  for (const tok of argv) {
    if (tok.startsWith('-')) break
    const next = path ? `${path} ${tok}` : tok
    if (!surface[next]) break
    path = next
    i++
  }
  const command = surface[path]
  if (!path || !command) return [`unknown command "${first}"`]

  const flags = command.flags
  const byShort = new Map(Object.entries(flags).flatMap(([name, f]) => (f.shorthand ? [[f.shorthand, name]] : [])))
  const problems: string[] = []

  const rest = argv.slice(i)
  for (let j = 0; j < rest.length; j++) {
    const tok = rest[j] ?? ''
    if (!tok.startsWith('-') || tok === '-') continue // positional argument
    let name: string | undefined
    let inlineValue: boolean
    if (tok.startsWith('--')) {
      const eq = tok.indexOf('=')
      name = eq === -1 ? tok.slice(2) : tok.slice(2, eq)
      inlineValue = eq !== -1
    } else {
      name = byShort.get(tok.slice(1, 2))
      inlineValue = tok.length > 2
      if (!name) {
        problems.push(`"ga4 ${path}" has no flag ${tok}`)
        continue
      }
    }
    const flag = flags[name]
    if (!flag) {
      problems.push(`"ga4 ${path}" has no flag --${name}`)
      continue
    }
    if (flag.type === 'bool' || inlineValue) continue
    if (rest[j + 1] === undefined) problems.push(`"ga4 ${path}" flag --${name} needs a value`)
    j++
  }
  return problems
}

// ---------------------------------------------------------------------------

const cliSpecs = SPECS.filter((s): s is CliToolSpec => s.kind === 'cli')

describe('CLI contract (testdata/cli-surface.json)', () => {
  it('checkArgv rejects unknown flags and commands', () => {
    expect(checkArgv(['gsc', 'sitemaps', 'list', '--site', 'x'])).toEqual([])
    expect(checkArgv(['gsc', 'sitemaps', 'list', '--no-such-flag'])).toHaveLength(1)
    expect(checkArgv(['no-such-command'])).toHaveLength(1)
  })

  it.each(cliSpecs.map((s) => [s.tool.name, s] as const))('%s builds argv the CLI accepts', (_name, spec) => {
    const inputs = sampleInputs(spec.schema as AnySchema)
    expect(inputs.length, 'no valid sample input could be generated; extend sample()').toBeGreaterThan(0)
    for (const input of inputs) {
      const argv = [spec.command, ...spec.buildArgs(input as never)]
      expect(checkArgv(argv), `ga4 ${argv.join(' ')}`).toEqual([])
    }
  })

  it('native tools that shell out build argv the CLI accepts', async () => {
    const seen: string[][] = []
    const recorder = {
      execute: async (p: { command: string; args: string[] }) => {
        seen.push(p.command ? [p.command, ...p.args] : p.args)
        return { exitCode: 1, stdout: '', stderr: 'recorded', duration: 0 }
      },
    } as unknown as CLIExecutor

    await resolveConfigs(recorder, { all: true }).catch(() => undefined)
    await resolveConfigs(recorder, { config: 'configs/example.yaml' }).catch(() => undefined)
    for (const input of sampleInputs(gscMonitorUrlsSpec.schema as AnySchema)) {
      if ('config' in (input as object)) seen.push(['gsc', ...buildMonitorUrlsArgs(input as never)])
      else await gscMonitorUrlsSpec.run(input as never, recorder).catch(() => undefined)
    }

    expect(seen.length).toBeGreaterThan(3)
    for (const argv of seen) expect(checkArgv(argv), `ga4 ${argv.join(' ')}`).toEqual([])
  })
})
