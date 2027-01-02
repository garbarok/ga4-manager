import * as fc from 'fast-check'
import { describe, expect, it } from 'vitest'
import { SPECS } from './registry.js'
import type { CliToolSpec, ToolAnnotations } from './tool-spec.js'
import { checkWriteGate } from './write-gate.js'
import { stripANSI } from './utils/ansi-strip.js'
import { estimatePixelWidth } from './utils/pixel-width.js'
import { ToolError } from './utils/errors.js'
import { sampleInputs, type AnySchema } from './cli/sample-input.test.helper.js'

/**
 * Property-based tests: each states a rule that must hold for every input,
 * and fast-check searches for a counterexample. On failure it prints the
 * smallest input it found and a seed to replay it.
 */

const flag = fc.constantFrom(undefined, '', '0', '1', 'true', 'TRUE', ' true ', 'false', 'yes')
const on = (v: string | undefined) => ['1', 'true'].includes(v?.trim().toLowerCase() ?? '')

const annotations: fc.Arbitrary<ToolAnnotations | undefined> = fc.option(
  fc.record(
    { title: fc.constant('t'), readOnlyHint: fc.option(fc.boolean(), { nil: undefined }), destructiveHint: fc.option(fc.boolean(), { nil: undefined }) },
    { requiredKeys: ['title'] },
  ),
  { nil: undefined },
)

describe('write gate', () => {
  it('read-only mode refuses every tool not marked read-only, whatever else is set', async () => {
    await fc.assert(
      fc.property(annotations, flag, flag, fc.anything(), (ann, readOnly, allow, input) => {
        const res = checkWriteGate(ann, { GA4M_READ_ONLY: readOnly, GA4M_ALLOW_DESTRUCTIVE: allow }, input)
        if (on(readOnly) && ann?.readOnlyHint !== true) expect(res.allowed).toBe(false)
      }),
    )
  })

  it('a destructive call runs only with the opt-in or as a dry run', async () => {
    await fc.assert(
      fc.property(annotations, flag, flag, fc.option(fc.record({ dry_run: fc.anything() }), { nil: undefined }), (ann, readOnly, allow, input) => {
        const res = checkWriteGate(ann, { GA4M_READ_ONLY: readOnly, GA4M_ALLOW_DESTRUCTIVE: allow }, input)
        if (res.allowed && ann?.destructiveHint === true) {
          expect(on(allow) || input?.dry_run === true).toBe(true)
        }
      }),
    )
  })

  it('a read-only tool is never refused', async () => {
    await fc.assert(
      fc.property(flag, flag, fc.anything(), (readOnly, allow, input) => {
        const res = checkWriteGate({ title: 't', readOnlyHint: true }, { GA4M_READ_ONLY: readOnly, GA4M_ALLOW_DESTRUCTIVE: allow }, input)
        expect(res.allowed).toBe(true)
      }),
    )
  })
})

const sgr = fc.array(fc.integer({ min: 0, max: 107 }), { maxLength: 3 }).map((ps) => `\x1b[${ps.join(';')}m`)
const plain = fc.string().filter((s) => !s.includes('\x1b'))

describe('stripANSI', () => {
  it('recovers the original text from coloured output', async () => {
    await fc.assert(
      fc.property(fc.array(fc.tuple(sgr, plain)), (parts) => {
        const coloured = parts.map(([code, text]) => code + text).join('')
        expect(stripANSI(coloured)).toBe(parts.map(([, text]) => text).join(''))
      }),
    )
  })

  it('leaves text without escape characters unchanged and is idempotent', async () => {
    await fc.assert(
      fc.property(plain, (s) => {
        expect(stripANSI(s)).toBe(s)
      }),
    )
    await fc.assert(
      fc.property(fc.string(), (s) => {
        expect(stripANSI(stripANSI(s))).toBe(stripANSI(s))
      }),
    )
  })
})

describe('estimatePixelWidth', () => {
  it('is additive over concatenation and at least 3px per character', async () => {
    await fc.assert(
      fc.property(fc.string(), fc.string(), (a, b) => {
        expect(estimatePixelWidth(a + b)).toBe(estimatePixelWidth(a) + estimatePixelWidth(b))
        expect(estimatePixelWidth(a)).toBeGreaterThanOrEqual(3 * [...a].length)
      }),
    )
  })
})

// The CLI's stdout is untrusted input to these parsers: a new Go warning line,
// a truncated table or a changed format must produce a result or a ToolError
// that says what went wrong, never a bare TypeError/SyntaxError.
describe('CLI output parsers', () => {
  // Specs with resolveResult handle the whole CLIResult; dispatch-flow tests cover them.
  const cliSpecs = SPECS.filter((s): s is CliToolSpec & { parse: NonNullable<CliToolSpec['parse']> } =>
    s.kind === 'cli' && typeof s.parse === 'function')
  const lines = fc.array(
    fc.oneof(
      fc.string(),
      fc.constantFrom('{', '}', '[]', '{"results": null}', '{"success": true}', 'Total: 3', 'https://example.com/a  1  0  0  Success', '│ a │ b │', '| a | b |', '|---|---|'),
    ),
    { maxLength: 12 },
  )

  it.each(cliSpecs.map((s) => [s.tool.name, s] as const))('%s handles any stdout', async (_name, spec) => {
    const inputs = sampleInputs(spec.schema as AnySchema)
    expect(inputs.length).toBeGreaterThan(0)
    await fc.assert(
      fc.property(lines, fc.constantFrom(...inputs), (ls, input) => {
        try {
          spec.parse(ls.join('\n'), input as never)
        } catch (err) {
          if (!(err instanceof ToolError)) throw err
        }
      }),
      { numRuns: 300 },
    )
  })
})
