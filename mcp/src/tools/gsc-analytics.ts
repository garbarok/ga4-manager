import { z } from 'zod';
import { cli } from '../tool-spec.js';

// ============================================================================
// Valid Values for GSC Analytics
// ============================================================================

/**
 * Valid dimensions for Search Analytics queries
 * Max 3 dimensions allowed by GSC API
 */
export const VALID_DIMENSIONS = [
  'query',
  'page',
  'country',
  'device',
  'searchAppearance',
  'date',
] as const;

export type ValidDimension = typeof VALID_DIMENSIONS[number];

// ============================================================================
// GSC Analytics Run Tool
// ============================================================================

/**
 * Input schema for gsc_analytics_run tool
 *
 * Generates search analytics reports from Google Search Console.
 * This is the most important GSC tool for agents analyzing search performance.
 */
const SEARCH_TYPES = ['web', 'image', 'video', 'news', 'discover', 'googleNews', 'webMultimodal'] as const;
/** Search types the API accepts with scope generativeAi (mirrors generativeAISearchTypes in internal/gsc/scope.go). */
const GENERATIVE_AI_SEARCH_TYPES: readonly string[] = ['web', 'webMultimodal', 'discover'];

export const gscAnalyticsRunInputSchema = z.object({
  /** Site URL: domain property (sc-domain:example.com) or URL prefix (https://example.com/) */
  site: z.string().optional(),
  /** Path to configuration file (alternative to site) */
  config: z.string().optional(),
  /** Number of days to query (1-180, default: 30) */
  days: z.number().int().min(1).max(180).optional().default(30),
  /** Comma-separated dimensions (max 3): query, page, country, device, searchAppearance, date. CLI default: query,page (page with scope generativeAi) */
  dimensions: z.string().optional(),
  /** Maximum rows to return (1-25000, default: 100) */
  limit: z.number().int().min(1).max(25000).optional().default(100),
  /** Preview query without making API call */
  dry_run: z.boolean().optional(),
  /** Keep rows with average position >= this (applied over the fetched top rows) */
  min_position: z.number().min(0).optional(),
  /** Keep rows with average position <= this (applied over the fetched top rows) */
  max_position: z.number().min(0).optional(),
  /** Keep rows with at least this many impressions */
  min_impressions: z.number().int().min(0).optional(),
  /** Search type (default web) */
  search_type: z.enum(SEARCH_TYPES).optional(),
  /** overall (default) or generativeAi: AI Overviews, AI Mode and Discover generative AI only */
  scope: z.enum(['overall', 'generativeAi']).optional(),
}).refine(
  (data) => data.site || data.config,
  {
    error: 'Either site or config must be provided',
  }
).refine(
  (data) => data.scope !== 'generativeAi' || (data.min_position === undefined && data.max_position === undefined),
  { error: 'scope generativeAi returns no position: drop min_position / max_position' },
).refine(
  (data) => data.scope !== 'generativeAi' || !(data.dimensions ?? '').split(',').map(d => d.trim()).includes('query'),
  { error: "scope generativeAi has no query-level data: drop the 'query' dimension" },
).refine(
  (data) => data.scope !== 'generativeAi' || data.search_type === undefined || GENERATIVE_AI_SEARCH_TYPES.includes(data.search_type),
  { error: `scope generativeAi supports only search_type ${GENERATIVE_AI_SEARCH_TYPES.join(', ')}` },
);

export type GscAnalyticsRunInput = z.infer<typeof gscAnalyticsRunInputSchema>;

/**
 * Query metadata returned with analytics results
 */
export interface AnalyticsQueryMetadata {
  query_date: string;
  start_date: string;
  end_date: string;
  dimensions: string[];
  row_limit: number;
  filter_count: number;
  search_type?: string;
  scope?: string;
  /** True for scope generativeAi: the API returns no position, so rows and aggregates omit it. */
  position_omitted?: boolean;
  /** True when rows returned reached row_limit: more rows may exist, aggregates sum only the returned rows, and site_totals holds the query totals. */
  truncated?: boolean;
}

/**
 * Totals for the whole query (site, dates, search type, scope), from one
 * extra request without dimensions. Present only when metadata.truncated.
 */
export interface AnalyticsSiteTotals {
  clicks: number;
  impressions: number;
  ctr: number;
  /** Absent when metadata.position_omitted (scope generativeAi). */
  position?: number;
  /** Always true: min_position / max_position / min_impressions filter rows, never these totals. */
  before_row_filter: boolean;
}

/**
 * Aggregated metrics across all rows
 */
export interface AnalyticsAggregates {
  total_clicks: number;
  total_impressions: number;
  average_ctr: number;
  /** Absent when metadata.position_omitted (scope generativeAi). */
  average_position?: number;
}

/**
 * Single row of analytics data
 */
export interface AnalyticsRow {
  keys: string[];
  clicks: number;
  impressions: number;
  ctr: number;
  /** Absent when metadata.position_omitted (scope generativeAi). */
  position?: number;
}

/**
 * Quota status information
 */
export interface QuotaStatus {
  date: string;
  queries_used: number;
  queries_limit: number;
  remaining: number;
  percentage_used: number;
  status: 'healthy' | 'warning' | 'critical';
}

/**
 * Dry-run query preview
 */
export interface DryRunQuery {
  site_url: string;
  start_date: string;
  end_date: string;
  dimensions: string[];
  row_limit: number;
  data_state: string;
  filters?: Array<{
    dimension: string;
    operator: string;
    expression: string;
  }>;
}

/**
 * Analytics run output structure
 */
export interface AnalyticsRunOutput {
  success: boolean;
  operation: 'analytics';
  site?: string;
  period?: string;
  total_rows?: number;
  /** Sums over the returned rows (after row_filter). */
  aggregates?: AnalyticsAggregates;
  /** Query totals; set only when metadata.truncated. */
  site_totals?: AnalyticsSiteTotals;
  rows?: AnalyticsRow[];
  metadata?: AnalyticsQueryMetadata;
  quota?: QuotaStatus;
  dry_run?: DryRunQuery;
  /** Last date Search Console has final data for (YYYY-MM-DD). */
  data_through?: string;
  /** What the position/impression filter considered and kept. */
  row_filter?: {
    min_position?: number;
    max_position?: number;
    min_impressions?: number;
    rows_considered: number;
    rows_kept: number;
    note: string;
  };
  error?: string;
  validation_errors?: string[];
}

/**
 * Validate dimensions string
 */
export function validateDimensions(dimensionsStr: string): { valid: boolean; dimensions: string[]; errors: string[] } {
  const dimensions = dimensionsStr.split(',').map(d => d.trim()).filter(d => d.length > 0);
  const errors: string[] = [];

  if (dimensions.length === 0) {
    errors.push('At least one dimension is required');
  }

  if (dimensions.length > 3) {
    errors.push(`Maximum 3 dimensions allowed (GSC API limit), got ${dimensions.length}`);
  }

  const invalidDims = dimensions.filter(d => !VALID_DIMENSIONS.includes(d as ValidDimension));
  if (invalidDims.length > 0) {
    errors.push(`Invalid dimension(s): ${invalidDims.join(', ')}. Valid: ${VALID_DIMENSIONS.join(', ')}`);
  }

  return {
    valid: errors.length === 0,
    dimensions,
    errors,
  };
}

/**
 * Build CLI arguments for analytics run
 */
export function buildAnalyticsRunArgs(input: GscAnalyticsRunInput): string[] {
  const args: string[] = ['analytics', 'run'];

  if (input.config) {
    args.push('--config', input.config);
  } else if (input.site) {
    args.push('--site', input.site);
  }

  // Always pass days and limit: the CLI defaults differ (28 days, 1000 rows)
  // from this schema's (30, 100).
  args.push('--days', String(input.days ?? 30));

  if (input.dimensions !== undefined && input.dimensions !== 'query,page') {
    args.push('--dimensions', input.dimensions);
  }

  args.push('--limit', String(input.limit ?? 100));

  // Always request JSON from the CLI. parseJsonOutput is the ONLY parser that
  // preserves per-page rows; the CLI's own default is `table`
  // (cmd/gsc_analytics.go), whose output carries no rows once parsed by
  // parseTableOutput. This MCP tool always returns structured JSON, so there is
  // no output-format knob — omitting this flag previously dropped every
  // per-page breakdown.
  args.push('--format', 'json');

  if (input.dry_run) {
    args.push('--dry-run');
  }

  if (input.min_position !== undefined) args.push('--min-position', String(input.min_position));
  if (input.max_position !== undefined) args.push('--max-position', String(input.max_position));
  if (input.min_impressions !== undefined) args.push('--min-impressions', String(input.min_impressions));
  if (input.search_type) args.push('--type', input.search_type);
  if (input.scope) args.push('--scope', input.scope);

  return args;
}

/**
 * Parse CLI output for analytics run
 */
export function parseAnalyticsRunOutput(output: string): AnalyticsRunOutput {
  const result: AnalyticsRunOutput = {
    success: true,
    operation: 'analytics',
  };

  // Check for validation errors
  if (output.includes('Validation failed:')) {
    result.success = false;
    const errorMatch = output.match(/Validation failed:\s*(.+)/);
    result.error = errorMatch ? (errorMatch[1] ?? '').trim() : 'Validation failed';
    return result;
  }

  // Check for missing site/config error
  if (output.includes('Either --site or --config must be provided')) {
    result.success = false;
    result.error = 'Either --site or --config must be provided';
    return result;
  }

  // Check for client creation errors
  if (output.includes('Failed to create GSC client:')) {
    result.success = false;
    const errorMatch = output.match(/Failed to create GSC client:\s*(.+)/);
    result.error = errorMatch ? (errorMatch[1] ?? '').trim() : 'Failed to create GSC client';
    return result;
  }

  // Check for query execution errors
  if (output.includes('Failed to query search analytics:')) {
    result.success = false;
    const errorMatch = output.match(/Failed to query search analytics:\s*(.+)/);
    result.error = errorMatch ? (errorMatch[1] ?? '').trim() : 'Failed to query search analytics';
    return result;
  }

  // Check for config loading errors
  if (output.includes('Failed to load config:')) {
    result.success = false;
    const errorMatch = output.match(/Failed to load config:\s*(.+)/);
    result.error = errorMatch ? (errorMatch[1] ?? '').trim() : 'Failed to load config';
    return result;
  }

  // Check for missing search_console config
  if (output.includes('No search_console configuration found')) {
    result.success = false;
    result.error = 'No search_console configuration found in config file';
    return result;
  }

  // Parse dry-run output
  if (output.includes('Dry-run mode')) {
    return parseDryRunOutput(output);
  }

  // Parse JSON output (primary format for MCP). The CLI prepends human-readable
  // status lines (📊/📅/📈) and slog INFO lines before the JSON payload, so the
  // output does NOT start with '{'. Detect a JSON object anywhere — routing on
  // startsWith('{') misfires to parseTableOutput, which can't read JSON and
  // silently drops rows/aggregates (returns only site/period).
  if (/\{[\s\S]*\}/.test(output)) {
    return parseJsonOutput(output);
  }

  // Parse table/markdown output
  return parseTableOutput(output);
}

/**
 * Parse dry-run preview output
 */
function parseDryRunOutput(output: string): AnalyticsRunOutput {
  const result: AnalyticsRunOutput = {
    success: true,
    operation: 'analytics',
  };

  const dryRun: DryRunQuery = {
    site_url: '',
    start_date: '',
    end_date: '',
    dimensions: [],
    row_limit: 0,
    data_state: 'final',
  };

  // Extract Site URL
  const siteMatch = output.match(/Site URL:\s*(.+)/);
  if (siteMatch) {
    dryRun.site_url = (siteMatch[1] ?? '').trim();
    result.site = (siteMatch[1] ?? '').trim();
  }

  // Extract Date Range
  const dateRangeMatch = output.match(/Date Range:\s*(\S+)\s+to\s+(\S+)/);
  if (dateRangeMatch) {
    dryRun.start_date = (dateRangeMatch[1] ?? '').trim();
    dryRun.end_date = (dateRangeMatch[2] ?? '').trim();
    result.period = `${(dateRangeMatch[1] ?? '').trim()} to ${(dateRangeMatch[2] ?? '').trim()}`;
  }

  // Extract Dimensions
  const dimensionsMatch = output.match(/Dimensions:\s*(.+)/);
  if (dimensionsMatch) {
    dryRun.dimensions = (dimensionsMatch[1] ?? '').trim().split(',').map(d => d.trim());
  }

  // Extract Row Limit
  const rowLimitMatch = output.match(/Row Limit:\s*(\d+)/);
  if (rowLimitMatch) {
    dryRun.row_limit = parseInt(rowLimitMatch[1] ?? '0', 10);
  }

  // Extract Data State
  const dataStateMatch = output.match(/Data State:\s*(\w+)/);
  if (dataStateMatch) {
    dryRun.data_state = (dataStateMatch[1] ?? '').trim();
  }

  // Extract Filters if present
  const filtersSection = output.match(/Filters:\s*([\s\S]*?)(?=\n\n|No API call made)/);
  if (filtersSection) {
    const filterRegex = /\d+\.\s*(\w+)\s+(\w+)\s+'([^']+)'/g;
    const filters: DryRunQuery['filters'] = [];
    let filterMatch;
    while ((filterMatch = filterRegex.exec(filtersSection[1] ?? '')) !== null) {
      filters.push({
        dimension: filterMatch[1] ?? '',
        operator: filterMatch[2] ?? '',
        expression: filterMatch[3] ?? '',
      });
    }
    if (filters.length > 0) {
      dryRun.filters = filters;
    }
  }

  result.dry_run = dryRun;
  return result;
}

/**
 * Parse JSON output from CLI
 */
function parseJsonOutput(output: string): AnalyticsRunOutput {
  const result: AnalyticsRunOutput = {
    success: true,
    operation: 'analytics',
  };

  try {
    // Find the JSON object in the output (may have preceding status messages)
    const jsonMatch = output.match(/\{[\s\S]*\}/);
    if (!jsonMatch) {
      result.success = false;
      result.error = 'No JSON data found in output';
      return result;
    }

    const data = JSON.parse(jsonMatch[0]);

    // Keys are snake_case since CLI 5.2.4; PascalCase covers older binaries.
    result.site = data.SiteURL || data.site_url;
    result.period = data.Period || data.period;
    result.total_rows = data.TotalRows || data.total_rows || 0;
    if (typeof data.data_through === 'string' && data.data_through) result.data_through = data.data_through;
    if (data.row_filter && typeof data.row_filter === 'object') result.row_filter = data.row_filter;

    const meta = data.Metadata || data.metadata;
    // generativeAi scope: the API returns no position, so a 0 would read as a
    // real ranking. Leave the fields out instead.
    const positionOmitted = Boolean(meta?.PositionOmitted || meta?.position_omitted);

    const totals = data.site_totals;
    if (totals && typeof totals === 'object') {
      result.site_totals = {
        clicks: totals.clicks ?? 0,
        impressions: totals.impressions ?? 0,
        ctr: totals.ctr ?? 0,
        before_row_filter: totals.before_row_filter !== false,
      };
      if (!positionOmitted && typeof totals.position === 'number') result.site_totals.position = totals.position;
    }

    // Parse aggregates
    const agg = data.Aggregates || data.aggregates;
    if (agg) {
      result.aggregates = {
        total_clicks: agg.TotalClicks || agg.total_clicks || 0,
        total_impressions: agg.TotalImpressions || agg.total_impressions || 0,
        average_ctr: agg.AverageCTR || agg.average_ctr || 0,
      };
      if (!positionOmitted) result.aggregates.average_position = agg.AveragePosition || agg.average_position || 0;
    }

    // Parse rows
    const rows = data.Rows || data.rows;
    if (rows && Array.isArray(rows)) {
      result.rows = rows.map((row: Record<string, unknown>) => {
        const out: AnalyticsRow = {
          keys: (row.Keys || row.keys || []) as string[],
          clicks: (row.Clicks || row.clicks || 0) as number,
          impressions: (row.Impressions || row.impressions || 0) as number,
          ctr: (row.CTR || row.ctr || 0) as number,
        };
        if (!positionOmitted) out.position = (row.Position || row.position || 0) as number;
        return out;
      });
    }

    // Parse metadata
    if (meta) {
      result.metadata = {
        query_date: meta.QueryDate || meta.query_date || '',
        start_date: meta.StartDate || meta.start_date || '',
        end_date: meta.EndDate || meta.end_date || '',
        dimensions: meta.Dimensions || meta.dimensions || [],
        row_limit: meta.RowLimit || meta.row_limit || 0,
        filter_count: meta.FilterCount || meta.filter_count || 0,
      };
      const searchType = meta.search_type || meta.SearchType;
      const scope = meta.scope || meta.Scope;
      if (searchType) result.metadata.search_type = searchType;
      if (scope) result.metadata.scope = scope;
      if (positionOmitted) result.metadata.position_omitted = true;
      if (meta.truncated || meta.Truncated) result.metadata.truncated = true;
    }

  } catch (e) {
    result.success = false;
    result.error = `Failed to parse JSON output: ${e instanceof Error ? e.message : 'Unknown error'}`;
  }

  return result;
}

/**
 * Parse table/markdown output from CLI
 */
function parseTableOutput(output: string): AnalyticsRunOutput {
  const result: AnalyticsRunOutput = {
    success: true,
    operation: 'analytics',
  };

  // Check for no data
  if (output.includes('No data found for this query')) {
    result.total_rows = 0;
    result.rows = [];
    result.aggregates = {
      total_clicks: 0,
      total_impressions: 0,
      average_ctr: 0,
      average_position: 0,
    };
    return result;
  }

  // Extract site from output. The CLI emits a progress line like
  //   "Querying search analytics for sc-domain:example.com..."
  // where the trailing "..." is purely cosmetic loading-indicator text, not
  // part of the actual site identifier. Strip trailing dots so callers don't
  // see "sc-domain:example.com..." in structured output (which would then
  // 404 if used as input to a follow-up call). See issue #49.
  const siteMatch = output.match(/Querying search analytics for\s+(\S+)/);
  if (siteMatch) {
    result.site = (siteMatch[1] ?? '').trim().replace(/\.+$/, '');
  }

  // Extract date range
  const dateRangeMatch = output.match(/Date range:\s*(\S+)\s+to\s+(\S+)\s+\((\d+)\s+days\)/);
  if (dateRangeMatch) {
    result.period = `${dateRangeMatch[1]} to ${dateRangeMatch[2]}`;
  }

  // Extract summary section
  const periodMatch = output.match(/Period:\s*(.+)/);
  if (periodMatch) {
    result.period = (periodMatch[1] ?? '').trim();
  }

  const totalRowsMatch = output.match(/Total Rows:\s*(\d+)/);
  if (totalRowsMatch) {
    result.total_rows = parseInt(totalRowsMatch[1] ?? '0', 10);
  }

  const totalClicksMatch = output.match(/Total Clicks:\s*(\d+)/);
  const totalImpressionsMatch = output.match(/Total Impressions:\s*(\d+)/);
  const avgCtrMatch = output.match(/Average CTR:\s*([\d.]+)%/);
  const avgPositionMatch = output.match(/Avg(?:erage)? Position:\s*([\d.]+)/);

  if (totalClicksMatch || totalImpressionsMatch) {
    result.aggregates = {
      total_clicks: totalClicksMatch ? parseInt(totalClicksMatch[1] ?? '0', 10) : 0,
      total_impressions: totalImpressionsMatch ? parseInt(totalImpressionsMatch[1] ?? '0', 10) : 0,
      average_ctr: avgCtrMatch ? parseFloat(avgCtrMatch[1] ?? '0') / 100 : 0,
      average_position: avgPositionMatch ? parseFloat(avgPositionMatch[1] ?? '0') : 0,
    };
  }

  // Parse quota status if present
  const quotaSection = output.match(/Daily Quota Status[\s\S]*?Quota usage (\w+)/);
  if (quotaSection) {
    const quotaDateMatch = output.match(/Date:\s*(\S+)/);
    const queriesUsedMatch = output.match(/Queries Used:\s*(\d+)\s*\/\s*(\d+)\s*\(([\d.]+)%\)/);
    const remainingMatch = output.match(/Remaining:\s*(\d+)/);

    if (queriesUsedMatch) {
      const usedPercent = parseFloat(queriesUsedMatch[3] ?? '0');
      let status: 'healthy' | 'warning' | 'critical' = 'healthy';
      if (usedPercent >= 95) {
        status = 'critical';
      } else if (usedPercent >= 75) {
        status = 'warning';
      }

      result.quota = {
        date: quotaDateMatch?.[1] ?? '',
        queries_used: parseInt(queriesUsedMatch[1] ?? '0', 10),
        queries_limit: parseInt(queriesUsedMatch[2] ?? '0', 10),
        remaining: remainingMatch ? parseInt(remainingMatch[1] ?? '0', 10) : 0,
        percentage_used: usedPercent,
        status,
      };
    }
  }

  return result;
}

/**
 * MCP Tool definition for gsc_analytics_run
 *
 * This is the most important GSC tool - agents will use it frequently
 * to analyze search performance, track rankings, and identify content opportunities.
 */
export const gscAnalyticsRunTool = {
  name: 'gsc_analytics_run',
  description: 'Generate search analytics reports from Google Search Console. Query search performance data including top queries, landing pages, CTR, positions, and more. This is the primary tool for SEO analysis and search performance monitoring. ' +
    'min_position / max_position / min_impressions filter the fetched top rows server-side (row_filter reports rows considered vs kept). ' +
    'Returns data_through: the last date Search Console has final data for. ' +
    'aggregates sum the returned rows only. When rows reach limit, metadata.truncated is true and site_totals gives the query totals from one extra request (before row filters); they can differ from by-page or by-query sums, which Search Console aggregates differently and which drop anonymized queries. ' +
    `scope=generativeAi limits clicks/impressions/CTR to AI Overviews, AI Mode and Discover generative AI (data from 2026-05-18; no position, no query dimension; search_type ${GENERATIVE_AI_SEARCH_TYPES.join(', ')}). ` +
    'site also accepts platform properties (sc-creator-profile:..., YouTube/Instagram/TikTok/X profiles verified in Search Console).',
  inputSchema: {
    type: 'object',
    properties: {
      site: {
        type: 'string',
        description: 'Site URL: domain property (sc-domain:example.com), URL prefix (https://example.com/) or platform property (sc-creator-profile:tiktok.com/user/xyz). Required unless config is provided.',
      },
      config: {
        type: 'string',
        description: 'Path to configuration file with search_console settings. Alternative to site parameter.',
      },
      days: {
        type: 'number',
        description: 'Number of days to query (1-180). Default: 30. Data is typically 2-3 days behind.',
        default: 30,
        minimum: 1,
        maximum: 180,
      },
      dimensions: {
        type: 'string',
        description: 'Comma-separated dimensions (max 3). Valid: query, page, country, device, searchAppearance, date. Default: query,page; page with scope generativeAi, which does not accept query.',
      },
      limit: {
        type: 'number',
        description: 'Maximum rows to return (1-25000). Default: 100. When the result hits it, metadata.truncated is true and site_totals carries the query totals.',
        default: 100,
        minimum: 1,
        maximum: 25000,
      },
      dry_run: {
        type: 'boolean',
        description: 'Preview query parameters without making the API call. Useful for validating configuration.',
        default: false,
      },
      min_position: {
        type: 'number',
        description: 'Keep rows with average position >= this, e.g. 4 for striking-distance work. Applied over the top `limit` rows fetched (GSC cannot filter by position); raise limit to widen the pool.',
      },
      max_position: {
        type: 'number',
        description: 'Keep rows with average position <= this, e.g. 20. Applied over the fetched top rows.',
      },
      min_impressions: {
        type: 'number',
        description: 'Keep rows with at least this many impressions.',
      },
      search_type: {
        type: 'string',
        enum: ['web', 'image', 'video', 'news', 'discover', 'googleNews', 'webMultimodal'],
        description: `Search type. Default: web. With scope generativeAi only ${GENERATIVE_AI_SEARCH_TYPES.join(', ')}.`,
      },
      scope: {
        type: 'string',
        enum: ['overall', 'generativeAi'],
        description: 'overall (default) or generativeAi: clicks, impressions and CTR from AI Overviews, AI Mode and Discover generative AI only. No position (metadata.position_omitted) and no query dimension; use dimensions page, date, country or device.',
      },
    },
    // Note: Zod schema handles mutual exclusivity validation
    // MCP doesn't support oneOf at top level
  },
  annotations: {
    title: 'Run Search Console analytics',
    readOnlyHint: true,
  },
};

// ============================================================================
// Exports
// ============================================================================

export const gscAnalyticsRunSpec = cli({
  tool: gscAnalyticsRunTool,
  schema: gscAnalyticsRunInputSchema,
  command: 'gsc',
  buildArgs: buildAnalyticsRunArgs,
  parse: (out) => parseAnalyticsRunOutput(out),
});
