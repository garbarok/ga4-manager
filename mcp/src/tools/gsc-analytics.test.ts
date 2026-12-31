import { describe, it, expect } from 'vitest';
import {
  gscAnalyticsRunInputSchema,
  gscAnalyticsRunTool,
  buildAnalyticsRunArgs,
  parseAnalyticsRunOutput,
  validateDimensions,
  VALID_DIMENSIONS,
  GscAnalyticsRunInput,
} from './gsc-analytics.js';

// ============================================================================
// Input Schema Validation Tests
// ============================================================================

describe('gsc_analytics_run input schema', () => {
  describe('site parameter', () => {
    it('accepts valid domain property site', () => {
      const input = { site: 'sc-domain:example.com' };
      const result = gscAnalyticsRunInputSchema.safeParse(input);
      expect(result.success).toBe(true);
    });

    it('accepts valid URL prefix site', () => {
      const input = { site: 'https://example.com/' };
      const result = gscAnalyticsRunInputSchema.safeParse(input);
      expect(result.success).toBe(true);
    });

    it('accepts site with all optional parameters', () => {
      const input = {
        site: 'sc-domain:example.com',
        days: 7,
        dimensions: 'query,page,country',
        limit: 500,
        dry_run: true,
      };
      const result = gscAnalyticsRunInputSchema.safeParse(input);
      expect(result.success).toBe(true);
    });
  });

  describe('config parameter', () => {
    it('accepts valid config path', () => {
      const input = { config: '/path/to/config.yaml' };
      const result = gscAnalyticsRunInputSchema.safeParse(input);
      expect(result.success).toBe(true);
    });

    it('accepts config with optional parameters', () => {
      const input = {
        config: 'configs/mysite.yaml',
        days: 14,
      };
      const result = gscAnalyticsRunInputSchema.safeParse(input);
      expect(result.success).toBe(true);
    });
  });

  describe('missing required parameters', () => {
    it('rejects empty input', () => {
      const input = {};
      const result = gscAnalyticsRunInputSchema.safeParse(input);
      expect(result.success).toBe(false);
    });

    it('rejects input with only optional parameters', () => {
      const input = { days: 30 };
      const result = gscAnalyticsRunInputSchema.safeParse(input);
      expect(result.success).toBe(false);
    });
  });

  describe('days parameter validation', () => {
    it('accepts minimum days (1)', () => {
      const input = { site: 'sc-domain:example.com', days: 1 };
      const result = gscAnalyticsRunInputSchema.safeParse(input);
      expect(result.success).toBe(true);
    });

    it('accepts maximum days (180)', () => {
      const input = { site: 'sc-domain:example.com', days: 180 };
      const result = gscAnalyticsRunInputSchema.safeParse(input);
      expect(result.success).toBe(true);
    });

    it('rejects days below minimum', () => {
      const input = { site: 'sc-domain:example.com', days: 0 };
      const result = gscAnalyticsRunInputSchema.safeParse(input);
      expect(result.success).toBe(false);
    });

    it('rejects days above maximum', () => {
      const input = { site: 'sc-domain:example.com', days: 181 };
      const result = gscAnalyticsRunInputSchema.safeParse(input);
      expect(result.success).toBe(false);
    });

    it('rejects non-integer days', () => {
      const input = { site: 'sc-domain:example.com', days: 7.5 };
      const result = gscAnalyticsRunInputSchema.safeParse(input);
      expect(result.success).toBe(false);
    });
  });

  describe('limit parameter validation', () => {
    it('accepts minimum limit (1)', () => {
      const input = { site: 'sc-domain:example.com', limit: 1 };
      const result = gscAnalyticsRunInputSchema.safeParse(input);
      expect(result.success).toBe(true);
    });

    it('accepts maximum limit (25000)', () => {
      const input = { site: 'sc-domain:example.com', limit: 25000 };
      const result = gscAnalyticsRunInputSchema.safeParse(input);
      expect(result.success).toBe(true);
    });

    it('rejects limit below minimum', () => {
      const input = { site: 'sc-domain:example.com', limit: 0 };
      const result = gscAnalyticsRunInputSchema.safeParse(input);
      expect(result.success).toBe(false);
    });

    it('rejects limit above maximum', () => {
      const input = { site: 'sc-domain:example.com', limit: 25001 };
      const result = gscAnalyticsRunInputSchema.safeParse(input);
      expect(result.success).toBe(false);
    });
  });
});

// ============================================================================
// Dimension Validation Tests
// ============================================================================

describe('validateDimensions', () => {
  it('validates single dimension', () => {
    const result = validateDimensions('query');
    expect(result.valid).toBe(true);
    expect(result.dimensions).toEqual(['query']);
    expect(result.errors).toHaveLength(0);
  });

  it('validates multiple valid dimensions', () => {
    const result = validateDimensions('query,page,country');
    expect(result.valid).toBe(true);
    expect(result.dimensions).toEqual(['query', 'page', 'country']);
  });

  it('trims whitespace from dimensions', () => {
    const result = validateDimensions('query , page , device');
    expect(result.valid).toBe(true);
    expect(result.dimensions).toEqual(['query', 'page', 'device']);
  });

  it('rejects empty dimension string', () => {
    const result = validateDimensions('');
    expect(result.valid).toBe(false);
    expect(result.errors).toContain('At least one dimension is required');
  });

  it('rejects more than 3 dimensions', () => {
    const result = validateDimensions('query,page,country,device');
    expect(result.valid).toBe(false);
    expect(result.errors[0]).toContain('Maximum 3 dimensions allowed');
  });

  it('rejects invalid dimension', () => {
    const result = validateDimensions('query,invalid,page');
    expect(result.valid).toBe(false);
    expect(result.errors[0]).toContain('Invalid dimension(s): invalid');
  });

  it.each(VALID_DIMENSIONS)('accepts valid dimension: %s', (dim) => {
    const result = validateDimensions(dim);
    expect(result.valid).toBe(true);
  });
});

// ============================================================================
// Build Args Tests
// ============================================================================

describe('buildAnalyticsRunArgs', () => {
  it('builds args with site only', () => {
    const args = buildAnalyticsRunArgs({ site: 'sc-domain:example.com' } as GscAnalyticsRunInput);
    expect(args).toEqual(['analytics', 'run', '--site', 'sc-domain:example.com', '--days', '30', '--limit', '100', '--format', 'json']);
  });

  it('builds args with config only', () => {
    const args = buildAnalyticsRunArgs({ config: 'configs/mysite.yaml' } as GscAnalyticsRunInput);
    expect(args).toEqual(['analytics', 'run', '--config', 'configs/mysite.yaml', '--days', '30', '--limit', '100', '--format', 'json']);
  });

  it('builds args with custom days', () => {
    const args = buildAnalyticsRunArgs({ site: 'sc-domain:example.com', days: 7 } as GscAnalyticsRunInput);
    expect(args).toContain('--days');
    expect(args).toContain('7');
  });

  // The CLI defaults differ (28 days, 1000 rows): never rely on them.
  it('always passes days, 30 when omitted', () => {
    const args = buildAnalyticsRunArgs(gscAnalyticsRunInputSchema.parse({ site: 'sc-domain:example.com' }));
    expect(args[args.indexOf('--days') + 1]).toBe('30');
  });

  it('builds args with custom dimensions', () => {
    const args = buildAnalyticsRunArgs({ site: 'sc-domain:example.com', dimensions: 'query,device' } as GscAnalyticsRunInput);
    expect(args).toContain('--dimensions');
    expect(args).toContain('query,device');
  });

  it('omits default dimensions (query,page)', () => {
    const args = buildAnalyticsRunArgs({ site: 'sc-domain:example.com', dimensions: 'query,page' } as GscAnalyticsRunInput);
    expect(args).not.toContain('--dimensions');
  });

  it('builds args with custom limit', () => {
    const args = buildAnalyticsRunArgs({ site: 'sc-domain:example.com', limit: 500 } as GscAnalyticsRunInput);
    expect(args).toContain('--limit');
    expect(args).toContain('500');
  });

  it('always passes limit, 100 when omitted', () => {
    const args = buildAnalyticsRunArgs(gscAnalyticsRunInputSchema.parse({ site: 'sc-domain:example.com' }));
    expect(args[args.indexOf('--limit') + 1]).toBe('100');
    const explicit = buildAnalyticsRunArgs(gscAnalyticsRunInputSchema.parse({ site: 'sc-domain:example.com', limit: 100 }));
    expect(explicit[explicit.indexOf('--limit') + 1]).toBe('100');
  });

  // The CLI is ALWAYS asked for JSON: it is the only output the MCP can parse
  // into per-page rows (the CLI default, `table`, drops them). There is no
  // user-facing output-format knob.
  it('always requests JSON from the CLI', () => {
    const args = buildAnalyticsRunArgs({ site: 'sc-domain:example.com' } as GscAnalyticsRunInput);
    expect(args).toContain('--format');
    expect(args[args.indexOf('--format') + 1]).toBe('json');
  });

  it('builds args with dry-run flag', () => {
    const args = buildAnalyticsRunArgs({ site: 'sc-domain:example.com', dry_run: true } as GscAnalyticsRunInput);
    expect(args).toContain('--dry-run');
  });

  it('omits dry-run when false', () => {
    const args = buildAnalyticsRunArgs({ site: 'sc-domain:example.com', dry_run: false } as GscAnalyticsRunInput);
    expect(args).not.toContain('--dry-run');
  });

  it('builds args with all options', () => {
    const input: GscAnalyticsRunInput = {
      site: 'sc-domain:example.com',
      days: 14,
      dimensions: 'query,country',
      limit: 200,
      dry_run: true,
    };
    const args = buildAnalyticsRunArgs(input);
    expect(args).toContain('--site');
    expect(args).toContain('--days');
    expect(args).toContain('--dimensions');
    expect(args).toContain('--limit');
    expect(args).toContain('--format');
    expect(args).toContain('--dry-run');
  });
});

// ============================================================================
// Parse Output Tests - Dry Run
// ============================================================================

describe('parseAnalyticsRunOutput - dry run', () => {
  it('parses dry-run output with basic parameters', () => {
    const output = `
Dry-run mode - Preview of search analytics query

Site URL:     sc-domain:example.com
Date Range:   2024-01-01 to 2024-01-30
Dimensions:   query, page
Row Limit:    100
Data State:   final

No API call made. Remove --dry-run to execute query.
`;

    const result = parseAnalyticsRunOutput(output);

    expect(result.success).toBe(true);
    expect(result.operation).toBe('analytics');
    expect(result.site).toBe('sc-domain:example.com');
    expect(result.period).toBe('2024-01-01 to 2024-01-30');
    expect(result.dry_run).toBeDefined();
    expect(result.dry_run?.site_url).toBe('sc-domain:example.com');
    expect(result.dry_run?.dimensions).toEqual(['query', 'page']);
    expect(result.dry_run?.row_limit).toBe(100);
    expect(result.dry_run?.data_state).toBe('final');
  });

  it('parses dry-run output with filters', () => {
    const output = `
Dry-run mode - Preview of search analytics query

Site URL:     sc-domain:example.com
Date Range:   2024-01-01 to 2024-01-30
Dimensions:   query
Row Limit:    50
Data State:   final

Filters:
  1. query contains 'blog'
  2. page equals '/articles/'

No API call made. Remove --dry-run to execute query.
`;

    const result = parseAnalyticsRunOutput(output);

    expect(result.success).toBe(true);
    expect(result.dry_run?.filters).toHaveLength(2);
    expect(result.dry_run?.filters?.[0]).toMatchObject({
      dimension: 'query',
      operator: 'contains',
      expression: 'blog',
    });
  });
});

// ============================================================================
// Parse Output Tests - JSON Format
// ============================================================================

describe('parseAnalyticsRunOutput - JSON format', () => {
  it('parses successful JSON output with full data', () => {
    const output = `
{
  "SiteURL": "sc-domain:example.com",
  "Period": "2024-01-01 to 2024-01-30",
  "TotalRows": 50,
  "Aggregates": {
    "TotalClicks": 1500,
    "TotalImpressions": 50000,
    "AverageCTR": 0.03,
    "AveragePosition": 15.5
  },
  "Rows": [
    {
      "Keys": ["best products", "https://example.com/products"],
      "Clicks": 100,
      "Impressions": 2000,
      "CTR": 0.05,
      "Position": 3.5
    },
    {
      "Keys": ["top reviews", "https://example.com/reviews"],
      "Clicks": 80,
      "Impressions": 1800,
      "CTR": 0.044,
      "Position": 5.2
    }
  ],
  "Metadata": {
    "QueryDate": "2024-02-01T10:30:00Z",
    "StartDate": "2024-01-01",
    "EndDate": "2024-01-30",
    "Dimensions": ["query", "page"],
    "RowLimit": 100,
    "FilterCount": 0
  }
}`;

    const result = parseAnalyticsRunOutput(output);

    expect(result.success).toBe(true);
    expect(result.site).toBe('sc-domain:example.com');
    expect(result.period).toBe('2024-01-01 to 2024-01-30');
    expect(result.total_rows).toBe(50);
    expect(result.aggregates).toMatchObject({
      total_clicks: 1500,
      total_impressions: 50000,
      average_ctr: 0.03,
      average_position: 15.5,
    });
    expect(result.rows).toHaveLength(2);
    expect(result.rows?.[0]).toMatchObject({
      keys: ['best products', 'https://example.com/products'],
      clicks: 100,
      impressions: 2000,
    });
    expect(result.metadata).toMatchObject({
      start_date: '2024-01-01',
      end_date: '2024-01-30',
      dimensions: ['query', 'page'],
    });
  });

  it('parses JSON output with snake_case keys', () => {
    const output = `
{
  "site_url": "sc-domain:example.com",
  "period": "2024-01-01 to 2024-01-30",
  "total_rows": 10,
  "aggregates": {
    "total_clicks": 500,
    "total_impressions": 10000,
    "average_ctr": 0.05,
    "average_position": 8.3
  },
  "rows": [
    {
      "keys": ["test query"],
      "clicks": 50,
      "impressions": 1000,
      "ctr": 0.05,
      "position": 4.0
    }
  ]
}`;

    const result = parseAnalyticsRunOutput(output);

    expect(result.success).toBe(true);
    expect(result.site).toBe('sc-domain:example.com');
    expect(result.total_rows).toBe(10);
    expect(result.aggregates?.total_clicks).toBe(500);
    expect(result.rows?.[0]!.clicks).toBe(50);
  });

  it('handles invalid JSON gracefully', () => {
    const output = `Some prefix text without valid JSON structure`;

    const result = parseAnalyticsRunOutput(output);

    // Since no JSON pattern found, it falls back to table parsing
    expect(result.success).toBe(true);
  });

  it('handles JSON output with no data', () => {
    const output = `
{
  "SiteURL": "sc-domain:example.com",
  "Period": "2024-01-01 to 2024-01-30",
  "TotalRows": 0,
  "Rows": [],
  "Aggregates": {
    "TotalClicks": 0,
    "TotalImpressions": 0,
    "AverageCTR": 0,
    "AveragePosition": 0
  }
}`;

    const result = parseAnalyticsRunOutput(output);

    expect(result.success).toBe(true);
    expect(result.total_rows).toBe(0);
    expect(result.rows).toHaveLength(0);
  });
});

// ============================================================================
// Parse Output Tests - Table/Markdown Format
// ============================================================================

describe('parseAnalyticsRunOutput - table format', () => {
  it('parses table output with summary section', () => {
    const output = `
Querying search analytics for sc-domain:example.com
Date range: 2024-01-01 to 2024-01-30 (30 days)
Dimensions: query, page

Query                           Page                             Clicks  Impressions  CTR      Position
best products                   https://example.com/products     100     2000         5.0%     3.5
top reviews                     https://example.com/reviews      80      1800         4.4%     5.2

=== Report Summary ===
Period:         2024-01-01 to 2024-01-30
Total Rows:     50
Total Clicks:   1500
Total Impressions: 50000
Average CTR:    3.00%
Avg Position:   15.5
`;

    const result = parseAnalyticsRunOutput(output);

    expect(result.success).toBe(true);
    expect(result.site).toBe('sc-domain:example.com');
    expect(result.period).toBe('2024-01-01 to 2024-01-30');
    expect(result.total_rows).toBe(50);
    expect(result.aggregates).toMatchObject({
      total_clicks: 1500,
      total_impressions: 50000,
      average_ctr: 0.03,
      average_position: 15.5,
    });
  });

  it('parses no data response', () => {
    const output = `
Querying search analytics for sc-domain:example.com...
Date range: 2024-01-01 to 2024-01-30 (30 days)

No data found for this query
`;

    const result = parseAnalyticsRunOutput(output);

    expect(result.success).toBe(true);
    expect(result.total_rows).toBe(0);
    expect(result.rows).toHaveLength(0);
  });

  it('parses output with quota status - healthy', () => {
    const output = `
Querying search analytics for sc-domain:example.com...

Total Rows:     50
Total Clicks:   1500
Total Impressions: 50000
Average CTR:    3.00%
Avg Position:   15.5

=== Daily Quota Status ===
Date:           2024-02-01
Queries Used:   150 / 2000 (7.5%)
Remaining:      1850
Quota usage healthy
`;

    const result = parseAnalyticsRunOutput(output);

    expect(result.success).toBe(true);
    expect(result.quota).toBeDefined();
    expect(result.quota?.queries_used).toBe(150);
    expect(result.quota?.queries_limit).toBe(2000);
    expect(result.quota?.remaining).toBe(1850);
    expect(result.quota?.percentage_used).toBe(7.5);
    expect(result.quota?.status).toBe('healthy');
  });

  it('parses output with quota status - warning', () => {
    const output = `
=== Daily Quota Status ===
Date:           2024-02-01
Queries Used:   1600 / 2000 (80.0%)
Remaining:      400
Quota usage warning
`;

    const result = parseAnalyticsRunOutput(output);

    expect(result.quota?.status).toBe('warning');
  });

  it('parses output with quota status - critical', () => {
    const output = `
=== Daily Quota Status ===
Date:           2024-02-01
Queries Used:   1950 / 2000 (97.5%)
Remaining:      50
Quota usage critical
`;

    const result = parseAnalyticsRunOutput(output);

    expect(result.quota?.status).toBe('critical');
  });
});

// ============================================================================
// Parse Output Tests - Error Handling
// ============================================================================

describe('parseAnalyticsRunOutput - errors', () => {
  it('handles validation error', () => {
    const output = `
Validation failed: days must be between 1 and 180, got 200
`;

    const result = parseAnalyticsRunOutput(output);

    expect(result.success).toBe(false);
    expect(result.error).toContain('days must be between 1 and 180');
  });

  it('handles missing site/config error', () => {
    const output = `
Either --site or --config must be provided
`;

    const result = parseAnalyticsRunOutput(output);

    expect(result.success).toBe(false);
    expect(result.error).toBe('Either --site or --config must be provided');
  });

  it('handles client creation error', () => {
    const output = `
Failed to create GSC client: credentials not found
`;

    const result = parseAnalyticsRunOutput(output);

    expect(result.success).toBe(false);
    expect(result.error).toContain('credentials not found');
  });

  it('handles query execution error', () => {
    const output = `
Failed to query search analytics: site not verified
`;

    const result = parseAnalyticsRunOutput(output);

    expect(result.success).toBe(false);
    expect(result.error).toContain('site not verified');
  });

  it('handles config loading error', () => {
    const output = `
Failed to load config: file not found
`;

    const result = parseAnalyticsRunOutput(output);

    expect(result.success).toBe(false);
    expect(result.error).toContain('file not found');
  });

  it('handles missing search_console config', () => {
    const output = `
No search_console configuration found in configs/mysite.yaml
`;

    const result = parseAnalyticsRunOutput(output);

    expect(result.success).toBe(false);
    expect(result.error).toContain('No search_console configuration found');
  });
});

// ============================================================================
// Tool Definition Tests
// ============================================================================

describe('gscAnalyticsRunTool definition', () => {
  it('has correct tool name', () => {
    expect(gscAnalyticsRunTool.name).toBe('gsc_analytics_run');
  });

  it('has descriptive description', () => {
    expect(gscAnalyticsRunTool.description).toContain('search analytics');
    expect(gscAnalyticsRunTool.description).toContain('Google Search Console');
  });

  it('has proper input schema with required fields', () => {
    expect(gscAnalyticsRunTool.inputSchema.type).toBe('object');
    expect(gscAnalyticsRunTool.inputSchema.properties.site).toBeDefined();
    expect(gscAnalyticsRunTool.inputSchema.properties.config).toBeDefined();
    // Note: oneOf removed - Zod schema handles validation
  });

  it('defines all optional parameters', () => {
    const props = gscAnalyticsRunTool.inputSchema.properties;
    expect(props.days).toBeDefined();
    expect(props.dimensions).toBeDefined();
    expect(props.limit).toBeDefined();
    expect(props.dry_run).toBeDefined();
  });
});

describe('position and impression filters', () => {
  it('passes the filter flags to the CLI', () => {
    const args = buildAnalyticsRunArgs({ site: 'sc-domain:example.com', days: 30, dimensions: 'query,page', limit: 1000, min_position: 4, max_position: 20, min_impressions: 50 })
    expect(args).toEqual(expect.arrayContaining(['--min-position', '4', '--max-position', '20', '--min-impressions', '50']))
  })
  it('parses data_through and row_filter from CLI JSON', () => {
    const out = parseAnalyticsRunOutput(JSON.stringify({
      SiteURL: 'sc-domain:example.com', Period: 'x', TotalRows: 1, Rows: [{ Keys: ['q'], Clicks: 1, Impressions: 60, CTR: 0.01, Position: 7 }],
      data_through: '2026-01-09',
      row_filter: { min_position: 4, rows_considered: 10, rows_kept: 1, note: 'n' },
    }))
    expect(out).toMatchObject({ data_through: '2026-01-09', row_filter: { rows_considered: 10, rows_kept: 1 } })
  })
})

describe('generative AI scope and search type', () => {
  it('passes scope and search_type to the CLI', () => {
    const input = gscAnalyticsRunInputSchema.parse({
      site: 'sc-creator-profile:tiktok.com/user/xyz',
      dimensions: 'page',
      scope: 'generativeAi',
      search_type: 'discover',
    });
    const args = buildAnalyticsRunArgs(input);
    expect(args).toEqual(expect.arrayContaining(['--scope', 'generativeAi', '--type', 'discover']));
  });

  it('rejects position filters with scope generativeAi', () => {
    const result = gscAnalyticsRunInputSchema.safeParse({ site: 'sc-domain:example.com', scope: 'generativeAi', min_position: 4 });
    expect(result.success).toBe(false);
  });

  it.each(['image', 'video', 'news', 'googleNews'])('rejects search_type %s with scope generativeAi', (searchType) => {
    const result = gscAnalyticsRunInputSchema.safeParse({ site: 'sc-domain:example.com', scope: 'generativeAi', search_type: searchType });
    expect(result.success).toBe(false);
    expect(result.error?.issues[0]?.message).toBe('scope generativeAi supports only search_type web, webMultimodal, discover');
  });

  it.each(['web', 'webMultimodal', 'discover'])('accepts search_type %s with scope generativeAi', (searchType) => {
    expect(gscAnalyticsRunInputSchema.safeParse({ site: 'sc-domain:example.com', scope: 'generativeAi', search_type: searchType }).success).toBe(true);
  });

  it('accepts search_type image without scope', () => {
    expect(gscAnalyticsRunInputSchema.safeParse({ site: 'sc-domain:example.com', search_type: 'image' }).success).toBe(true);
  });

  it('rejects the query dimension with scope generativeAi at input validation', () => {
    const result = gscAnalyticsRunInputSchema.safeParse({ site: 'sc-domain:example.com', scope: 'generativeAi', dimensions: 'page, query' });
    expect(result.success).toBe(false);
  });

  it('accepts scope generativeAi without dimensions and lets the CLI pick page', () => {
    const input = gscAnalyticsRunInputSchema.parse({ site: 'sc-domain:example.com', scope: 'generativeAi' });
    expect(buildAnalyticsRunArgs(input)).not.toContain('--dimensions');
  });

  it('rejects unknown scope', () => {
    expect(gscAnalyticsRunInputSchema.safeParse({ site: 'sc-domain:example.com', scope: 'ai' }).success).toBe(false);
  });

  it('surfaces scope metadata from CLI JSON', () => {
    const out = parseAnalyticsRunOutput(JSON.stringify({
      SiteURL: 'sc-domain:example.com',
      Rows: [{ Keys: ['https://example.com/a'], Clicks: 420, Impressions: 12500, CTR: 0.0336, Position: 0 }],
      TotalRows: 1,
      Metadata: { Dimensions: ['page'], Scope: 'generativeAi', SearchType: 'web', PositionOmitted: true },
    }));
    expect(out.metadata?.scope).toBe('generativeAi');
    expect(out.metadata?.search_type).toBe('web');
    expect(out.metadata?.position_omitted).toBe(true);
  });

  it('omits position from rows and aggregates for scope generativeAi', () => {
    const out = parseAnalyticsRunOutput(JSON.stringify({
      SiteURL: 'sc-domain:example.com',
      Rows: [{ Keys: ['https://example.com/a'], Clicks: 420, Impressions: 12500, CTR: 0.0336 }],
      TotalRows: 1,
      Aggregates: { TotalClicks: 420, TotalImpressions: 12500, AverageCTR: 0.0336 },
      Metadata: { Dimensions: ['page'], Scope: 'generativeAi', PositionOmitted: true },
    }));
    expect(out.rows?.[0]).toEqual({ keys: ['https://example.com/a'], clicks: 420, impressions: 12500, ctr: 0.0336 });
    expect(out.rows?.[0]).not.toHaveProperty('position');
    expect(out.aggregates).not.toHaveProperty('average_position');
    expect(JSON.stringify(out)).not.toMatch(/position"\s*:/);
  });

  it('keeps position for the web scope', () => {
    const out = parseAnalyticsRunOutput(JSON.stringify({
      SiteURL: 'sc-domain:example.com',
      Rows: [{ Keys: ['seo tools'], Clicks: 10, Impressions: 100, CTR: 0.1, Position: 4.2 }],
      TotalRows: 1,
      Aggregates: { TotalClicks: 10, TotalImpressions: 100, AverageCTR: 0.1, AveragePosition: 4.2 },
      Metadata: { Dimensions: ['query'] },
    }));
    expect(out.rows?.[0]?.position).toBe(4.2);
    expect(out.aggregates?.average_position).toBe(4.2);
    expect(out.metadata?.position_omitted).toBeUndefined();
  });
});

describe('snake_case CLI JSON (CLI 5.2.4+)', () => {
  it('parses every field from snake_case keys', () => {
    const out = parseAnalyticsRunOutput(JSON.stringify({
      period: '2026-11-01 to 2026-11-30',
      site_url: 'sc-domain:example.com',
      rows: [{ keys: ['/a'], clicks: 6, impressions: 100, ctr: 0.06 }],
      total_rows: 1,
      aggregates: { total_clicks: 6, total_impressions: 100, average_ctr: 0.06 },
      metadata: {
        query_date: '2026-12-01T00:00:00Z', start_date: '2026-11-01', end_date: '2026-11-30',
        dimensions: ['page'], row_limit: 1, filter_count: 0,
        search_type: 'discover', scope: 'generativeAi', position_omitted: true, truncated: true,
      },
      quota_used: 2,
    }));
    expect(out.site).toBe('sc-domain:example.com');
    expect(out.period).toBe('2026-11-01 to 2026-11-30');
    expect(out.total_rows).toBe(1);
    expect(out.rows).toEqual([{ keys: ['/a'], clicks: 6, impressions: 100, ctr: 0.06 }]);
    expect(out.aggregates).toEqual({ total_clicks: 6, total_impressions: 100, average_ctr: 0.06 });
    expect(out.metadata).toEqual({
      query_date: '2026-12-01T00:00:00Z', start_date: '2026-11-01', end_date: '2026-11-30',
      dimensions: ['page'], row_limit: 1, filter_count: 0,
      search_type: 'discover', scope: 'generativeAi', position_omitted: true, truncated: true,
    });
  });
});

describe('truncation and site totals', () => {
  const rows = [
    { Keys: ['/a'], Clicks: 6, Impressions: 100, CTR: 0.06, Position: 2 },
    { Keys: ['/b'], Clicks: 4, Impressions: 80, CTR: 0.05, Position: 3 },
    { Keys: ['/c'], Clicks: 3, Impressions: 60, CTR: 0.05, Position: 4 },
  ];

  it('surfaces truncated and site_totals next to the row sums', () => {
    const out = parseAnalyticsRunOutput(JSON.stringify({
      SiteURL: 'sc-domain:example.com', Rows: rows, TotalRows: 3,
      Aggregates: { TotalClicks: 13, TotalImpressions: 240, AverageCTR: 0.053, AveragePosition: 3 },
      Metadata: { Dimensions: ['page'], RowLimit: 3, Truncated: true },
      site_totals: { clicks: 120, impressions: 9000, ctr: 0.0133, position: 7.5, before_row_filter: true },
    }));
    expect(out.metadata?.truncated).toBe(true);
    expect(out.metadata?.row_limit).toBe(3);
    expect(out.total_rows).toBe(3);
    expect(out.aggregates?.total_clicks).toBe(13);
    expect(out.site_totals).toEqual({ clicks: 120, impressions: 9000, ctr: 0.0133, position: 7.5, before_row_filter: true });
  });

  it('omits site_totals.position for scope generativeAi', () => {
    const out = parseAnalyticsRunOutput(JSON.stringify({
      SiteURL: 'sc-domain:example.com', Rows: rows.map(({ Position: _p, ...r }) => r), TotalRows: 3,
      Metadata: { Dimensions: ['page'], RowLimit: 3, Truncated: true, Scope: 'generativeAi', PositionOmitted: true },
      site_totals: { clicks: 120, impressions: 9000, ctr: 0.0133, before_row_filter: true },
    }));
    expect(out.site_totals).toEqual({ clicks: 120, impressions: 9000, ctr: 0.0133, before_row_filter: true });
  });

  it('leaves a complete result unchanged', () => {
    const out = parseAnalyticsRunOutput(JSON.stringify({
      SiteURL: 'sc-domain:example.com', Rows: rows, TotalRows: 3,
      Aggregates: { TotalClicks: 13, TotalImpressions: 240, AverageCTR: 0.053, AveragePosition: 3 },
      Metadata: { Dimensions: ['page'], RowLimit: 100 },
    }));
    expect(out.metadata?.truncated).toBeUndefined();
    expect(out).not.toHaveProperty('site_totals');
    expect(out.aggregates?.total_clicks).toBe(13);
  });
});
