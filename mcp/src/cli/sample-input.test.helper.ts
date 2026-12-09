import type { z } from 'zod'

/**
 * Valid sample inputs generated from a tool's zod schema, for tests: one input
 * with every optional field set, plus one variant per enum value and per
 * boolean field, with unions expanded. Inputs the schema rejects (refinements)
 * are dropped.
 */

export type AnySchema = z.ZodType & { def: Record<string, any>; minValue?: number | null; maxValue?: number | null }

function sampleString(key: string): string {
  const k = key.toLowerCase()
  if (k.includes('site')) return 'sc-domain:example.com'
  if (k.includes('url') || k === 'page') return 'https://example.com/page'
  if (k.includes('date') || k === 'since' || k === 'until') return '2026-01-15'
  if (k.includes('config')) return 'configs/example.yaml'
  if (k.includes('property')) return '123456789'
  return 'sample'
}

/** A value for one schema node. `variant` overrides enum/boolean picks by field key. */
function sample(schema: AnySchema, key: string, variant: Map<string, unknown>): unknown {
  if (variant.has(key)) return variant.get(key)
  const def = schema.def
  switch (def.type) {
    case 'optional':
    case 'nullable':
    case 'default':
    case 'prefault':
    case 'readonly':
    case 'catch':
      return sample(def.innerType, key, variant)
    case 'pipe':
      return sample(def.in, key, variant)
    case 'object': {
      const out: Record<string, unknown> = {}
      for (const [k, v] of Object.entries(def.shape as Record<string, AnySchema>)) out[k] = sample(v, k, variant)
      return out
    }
    case 'string':
      return sampleString(key)
    case 'number':
    case 'int': {
      const min = schema.minValue ?? 1
      const max = schema.maxValue ?? Math.max(min, 7)
      return Number.isFinite(min) ? Math.min(Math.max(min, 1), max) : 1
    }
    case 'boolean':
      return true
    case 'enum':
      return Object.values(def.entries)[0]
    case 'literal':
      return def.values[0]
    case 'array':
      return [sample(def.element, key, variant)]
    case 'record':
      return {}
    case 'union':
      return sample(def.options[0], key, variant)
    default:
      return undefined
  }
}

/** Enum and boolean fields of an object schema (one level deep, through wrappers). */
function choiceFields(schema: AnySchema): [string, unknown[]][] {
  const unwrap = (s: AnySchema): AnySchema =>
    ['optional', 'nullable', 'default', 'prefault', 'readonly', 'catch'].includes(s.def.type) ? unwrap(s.def.innerType) : s.def.type === 'pipe' ? unwrap(s.def.in) : s
  const root = unwrap(schema)
  if (root.def.type !== 'object') return []
  const out: [string, unknown[]][] = []
  for (const [k, v] of Object.entries(root.def.shape as Record<string, AnySchema>)) {
    const inner = unwrap(v)
    if (inner.def.type === 'enum') out.push([k, Object.values(inner.def.entries)])
    if (inner.def.type === 'boolean') out.push([k, [true, false]])
  }
  return out
}

/** Every valid input we can generate for a schema, unions expanded. */
export function sampleInputs(schema: AnySchema): unknown[] {
  const roots = schema.def.type === 'union' ? (schema.def.options as AnySchema[]) : [schema]
  const inputs: unknown[] = []
  for (const root of roots) {
    const variants: Map<string, unknown>[] = [new Map()]
    for (const [k, values] of choiceFields(root)) for (const v of values) variants.push(new Map([[k, v]]))
    for (const variant of variants) {
      const candidate = sample(root, '', variant)
      const parsed = schema.safeParse(candidate)
      if (parsed.success) inputs.push(parsed.data)
    }
  }
  return inputs
}
