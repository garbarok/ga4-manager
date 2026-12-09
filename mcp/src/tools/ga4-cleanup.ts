import { z } from 'zod';
import { cli } from '../tool-spec.js';
import type { CLIExecutor } from '../cli/executor.js';
import type { CLIExecuteParams, CLIResult } from '../types/cli.js';
import { cliFailure, ErrorCode, errorResult } from '../utils/errors.js';

/**
 * Input schema for ga4_cleanup tool
 *
 * Supports three mutually exclusive ways to specify config:
 * - config_path: Full path to YAML config file
 * - project_name: Config file name (without .yaml extension)
 * - all: Cleanup all available configs
 *
 * Additional options:
 * - type: What to cleanup (conversions, dimensions, metrics, or all)
 * - dry_run: Preview changes without applying
 * - yes: Skip confirmation prompt (auto-confirm)
 */
export const ga4CleanupInputSchema = z.object({
  /** Path to YAML config file */
  config_path: z.string().optional(),
  /** Config file name (without .yaml) */
  project_name: z.string().optional(),
  /** Cleanup all available configs */
  all: z.boolean().optional(),
  /** What to cleanup: conversions, dimensions, metrics, or all (default: all) */
  type: z.enum(['conversions', 'dimensions', 'metrics', 'all']).optional(),
  /** Preview changes without applying */
  dry_run: z.boolean().optional(),
  /** Skip confirmation prompt */
  yes: z.boolean().optional(),
}).refine(
  (data) => data.config_path || data.project_name || data.all,
  {
    error: 'At least one of config_path, project_name, or all must be provided',
  }
);

export type GA4CleanupInput = z.infer<typeof ga4CleanupInputSchema>;

/**
 * Build CLI arguments from input
 *
 * @param input - Validated input
 * @returns Array of CLI arguments
 */
export function buildCleanupArgs(input: GA4CleanupInput): string[] {
  const args: string[] = [];

  if (input.config_path) {
    args.push('--config', input.config_path);
  } else if (input.project_name) {
    args.push('--project', input.project_name);
  } else if (input.all) {
    args.push('--all');
  }

  if (input.type && input.type !== 'all') {
    args.push('--type', input.type);
  }

  if (input.dry_run) {
    args.push('--dry-run');
  }

  // Always add --yes to skip interactive prompts in MCP context
  args.push('--yes', '--format', 'json');

  return args;
}

const resourceTypes = ['conversions', 'dimensions', 'metrics'] as const;
const resourceType = z.enum(resourceTypes);
const itemSchema = z.object({
  type: resourceType,
  name: z.string(),
  status: z.enum(['will_delete', 'will_archive', 'deleted', 'archived', 'already_removed', 'error']),
  error: z.string().optional(),
});
const projectSchema = z.object({
  name: z.string(),
  property_id: z.string(),
  items: z.array(itemSchema),
  cancelled: z.boolean().optional(),
});
const resultSchema = z.object({
  operation: z.literal('cleanup'),
  success: z.boolean(),
  dry_run: z.boolean(),
  projects: z.array(projectSchema),
  error: z.string().optional(),
});

type ProjectResult = z.infer<typeof projectSchema>;
type CleanupItem = Omit<z.infer<typeof itemSchema>, 'type'>;
type CleanupTypeResults = { items: CleanupItem[]; removed: number; already_removed: number; errors: number };
type CleanupOutput = Omit<z.infer<typeof resultSchema>, 'projects'> & {
  projects?: ProjectResult[];
  project?: { name: string; property_id: string };
  message?: string;
} & Partial<Record<z.infer<typeof resourceType>, CleanupTypeResults>>;

const legacySections = {
  conversions: { preview: 'Conversion Events to Remove', action: 'Removing conversion events', planned: 'will_delete', applied: 'deleted' },
  dimensions: { preview: 'Custom Dimensions to Remove', action: 'Archiving custom dimensions', planned: 'will_archive', applied: 'archived' },
  metrics: { preview: 'Custom Metrics to Remove', action: 'Archiving custom metrics', planned: 'will_archive', applied: 'archived' },
} as const;

/** Keep the existing summary fields alongside the per-project results. */
function summarize(output: CleanupOutput): CleanupOutput {
  const projects = output.projects ?? [];
  const [only] = projects;
  if (only && projects.length === 1) {
    output.project = { name: only.name, property_id: only.property_id };
  }
  const items = projects.flatMap((project) => project.items);
  for (const type of resourceTypes) {
    const group = items.filter((item) => item.type === type).map(({ name, status, error }) => ({
      name, status, ...(error === undefined ? {} : { error }),
    }));
    if (group.length === 0) continue;
    output[type] = {
      items: group,
      // Preserve the original MCP preview count. The per-item statuses distinguish plans.
      removed: group.filter(({ status }) => status === 'deleted' || status === 'archived' || status === 'will_delete' || status === 'will_archive').length,
      already_removed: group.filter(({ status }) => status === 'already_removed').length,
      errors: group.filter(({ status }) => status === 'error').length,
    };
  }
  if (projects.some((project) => project.cancelled)) output.message = 'Cleanup cancelled by user';
  else if (output.success && items.length === 0 && projects.length > 0) output.message = 'No cleanup configured for this project';
  return output;
}

const legacyProjectHeader = /^(?:📦 )?Project: ([^\r\n]+) \(Property: ([^\r\n)]*)\)[ \t]*$/gm;

/** Compatibility parser for ga4 binaries that predate cleanup --format json. */
export function parseCleanupOutput(output: string, dryRun: boolean): CleanupOutput {
  const matches = [...output.matchAll(legacyProjectHeader)];
  if (matches.length === 0) {
    const error = output.match(/^Error:\s*(.+)$/m)?.[1] ?? 'Unrecognized cleanup output from the ga4 CLI';
    return { success: false, error, operation: 'cleanup', dry_run: dryRun };
  }
  const projects = matches.map((match, index) => {
    const body = output.slice(match.index + match[0].length, matches[index + 1]?.index);
    const lines = body.split('\n');
    const items: ProjectResult['items'] = [];
    const expectedTypes = new Set<(typeof resourceTypes)[number]>();
    let active: (typeof resourceTypes)[number] | undefined;
    for (const rawLine of lines) {
      const line = rawLine.trim();
      const headingText = line.replace(/^🗑\uFE0F?\s*/, '');
      const heading = resourceTypes.find((type) =>
        headingText === legacySections[type][dryRun ? 'preview' : 'action'] + (dryRun ? ':' : '...'),
      );
      if (heading) {
        expectedTypes.add(heading);
        active = heading;
        continue;
      }
      if (/^(?:Dry-run |Cleanup |Next steps:|[═=]{5})/.test(line)) active = undefined;
      if (!active) continue;
      const section = legacySections[active];
      if (dryRun) {
        const name = line.match(/^[|│]?\s*([\w.-]+)\s*(?:[|│]\s*|\s+)Will be (?:deleted|archived)\b/)?.[1];
        if (name) items.push({ type: active, name, status: section.planned });
      } else {
        const applied = line.match(/^✓\s+(.+)$/);
        const absent = line.match(/^○\s+(.+)\s+\(already (?:removed|archived)\)$/);
        const failed = line.match(/^✗\s+(.+?):\s*(.*)$/);
        if (applied) items.push({ type: active, name: applied[1] ?? '', status: section.applied });
        else if (absent) items.push({ type: active, name: absent[1] ?? '', status: 'already_removed' });
        else if (failed) items.push({ type: active, name: failed[1] ?? '', status: 'error', error: failed[2] ?? '' });
      }
    }
    const cancelled = lines.some((line) => line.trim() === 'Cleanup cancelled.');
    const noItems = lines.some((line) => /^(?:⚠\uFE0F?\s*)?No cleanup configured for this project$/.test(line.trim()));
    const incomplete = !cancelled && (
      (items.length === 0 && !noItems) ||
      [...expectedTypes].some((type) => !items.some((item) => item.type === type))
    );
    return { project: { name: match[1] ?? '', property_id: match[2] ?? '', items, ...(cancelled ? { cancelled } : {}) }, incomplete };
  });
  const projectResults = projects.map(({ project }) => project);
  const errors = projectResults.flatMap((project) => project.items).filter((item) => item.status === 'error').length;
  const incomplete = projects.some((project) => project.incomplete);
  const error = incomplete
    ? 'Could not verify every cleanup result from the older ga4 binary'
    : errors ? 'cleanup failed for ' + errors + ' item(s)' : undefined;
  return summarize({
    success: !error && !projectResults.some((project) => project.cancelled),
    operation: 'cleanup',
    dry_run: dryRun,
    projects: projectResults,
    ...(error ? { error } : {}),
  });
}

function toDispatchResult(output: CleanupOutput) {
  if (output.success) return { output, isError: false };
  const error = errorResult(ErrorCode.CLI_FAILED, output.error ?? output.message ?? 'Cleanup failed').error;
  return { output: { ...output, error }, isError: true };
}

async function resolveCleanupResult(run: CLIResult, params: CLIExecuteParams, executor: CLIExecutor, input: GA4CleanupInput) {
  // Cobra rejects this flag before invoking cleanup. Never retry a run that could have made changes.
  if (run.exitCode === 1 && !run.stdout.trim() && /^Error: unknown flag: --format\r?(?:\n|$)/.test(run.stderr)) {
    const legacy = await executor.execute({ ...params, args: params.args.slice(0, -2) });
    if (legacy.exitCode !== 0) return { output: cliFailure(legacy, 'ga4_cleanup'), isError: true };
    return toDispatchResult(parseCleanupOutput(legacy.stdout, input.dry_run ?? false));
  }

  let raw: unknown;
  try {
    raw = JSON.parse(run.stdout);
  } catch {
    // Errors before a batch starts are written to stderr without a JSON result.
  }
  const parsed = resultSchema.safeParse(raw);
  if (!parsed.success) {
    const output = run.exitCode === 0
      ? errorResult(ErrorCode.CLI_FAILED, 'ga4 cleanup returned an invalid JSON result')
      : cliFailure(run, 'ga4_cleanup');
    return { output, isError: true };
  }
  if (run.exitCode !== 0 && parsed.data.success) {
    return { output: { ...summarize(parsed.data), ...cliFailure(run, 'ga4_cleanup') }, isError: true };
  }
  return toDispatchResult(summarize(parsed.data));
}

const ga4CleanupTool = {
  name: 'ga4_cleanup',
  description:
    'DESTRUCTIVE: Remove unused events, dimensions, and metrics from GA4. Blocked unless GA4M_ALLOW_DESTRUCTIVE=1.',
  inputSchema: {
    type: 'object',
    properties: {
      config_path: {
        type: 'string',
        description: 'Path to YAML config file'
      },
      project_name: {
        type: 'string',
        description: 'Config file name (without .yaml)'
      },
      all: {
        type: 'boolean',
        description: 'Cleanup all available configs'
      },
      type: {
        type: 'string',
        enum: ['conversions', 'dimensions', 'metrics', 'all'],
        default: 'all',
        description: 'What to cleanup: conversions, dimensions, metrics, or all'
      },
      dry_run: {
        type: 'boolean',
        description: 'Preview changes without applying'
      },
      yes: {
        type: 'boolean',
        description: 'Skip confirmation prompt (auto-confirm)'
      },
    },
    // Note: Zod schema handles mutual exclusivity validation
    // MCP doesn't support oneOf at top level
  },
  annotations: {
    title: 'Clean up GA4 resources',
    readOnlyHint: false,
    destructiveHint: true,
  },
};

export const ga4CleanupSpec = cli({
  tool: ga4CleanupTool,
  schema: ga4CleanupInputSchema,
  command: 'cleanup',
  buildArgs: buildCleanupArgs,
  resolveResult: resolveCleanupResult,
});
