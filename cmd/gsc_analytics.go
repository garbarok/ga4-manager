package cmd

import (
	"encoding/json"
	"fmt"
	"os"
	"strings"
	"time"

	"github.com/fatih/color"
	"github.com/spf13/cobra"
	"golang.org/x/text/cases"
	"golang.org/x/text/language"

	"github.com/garbarok/ga4-manager/internal/config"
	"github.com/garbarok/ga4-manager/internal/gsc"
	"github.com/garbarok/ga4-manager/internal/render"
)

var (
	gscAnalyticsSite       string
	gscAnalyticsConfig     string
	gscAnalyticsDays       int
	gscAnalyticsDimensions string
	gscAnalyticsFormat     string
	gscAnalyticsDryRun     bool
	gscAnalyticsRowLimit   int
	gscAnalyticsMinPos     float64
	gscAnalyticsMaxPos     float64
	gscAnalyticsMinImpr    int64
	gscAnalyticsType       string
	gscAnalyticsScope      string
)

var gscAnalyticsCmd = &cobra.Command{
	Use:   "analytics",
	Short: "Search analytics and performance reporting",
	Long: `Generate reports on search performance showing how users find your site on Google.

Query search analytics data including:
- Top search queries bringing traffic
- Top landing pages from search
- Click-through rates (CTR)
- Average positions in search results
- Geographic breakdown (by country)
- Device breakdown (desktop, mobile, tablet)

Output Formats:
  - table (default): Color-coded table view in terminal
  - json: Machine-readable JSON output for automation
  - csv: CSV format for spreadsheet analysis
  - markdown: Human-readable markdown report

Totals and --limit:
  - The summary totals (JSON Aggregates) sum the returned rows only
  - When the rows reach --limit, the result is marked Truncated and one extra
    request without dimensions adds the query's site totals (JSON site_totals),
    taken before --min-position/--max-position/--min-impressions
  - Site totals can differ from by-page or by-query sums: Search Console
    aggregates by property there and drops anonymized queries from query rows

Data Availability:
  - Up to 16 months of historical data
  - Data is typically 2-3 days behind
  - Final (fully processed) data is used by default

Rate Limits:
  - Shares quota with URL inspection (2,000/day)
  - 600 requests per minute per property
  - Rate limiting is automatic

Examples:
  # Generate report for last 30 days (default dimensions: query, page)
  ga4 gsc analytics run --site sc-domain:example.com --days 30

  # Report with specific dimensions
  ga4 gsc analytics run --site sc-domain:example.com --days 7 --dimensions query,page,country

  # Generate from config file (recommended)
  ga4 gsc analytics run --config configs/mysite.yaml

  # Export as CSV for Excel/Sheets
  ga4 gsc analytics run --config configs/mysite.yaml --format csv > report.csv

  # Export as JSON for automation
  ga4 gsc analytics run --config configs/mysite.yaml --format json

  # Generative AI performance (AI Overviews, AI Mode, Discover generative AI)
  ga4 gsc analytics run --site sc-domain:example.com --scope generativeAi --dimensions page

  # Platform property (YouTube, Instagram, TikTok or X profile verified in Search Console)
  ga4 gsc analytics run --site sc-creator-profile:tiktok.com/user/xyz --dimensions date

  # Dry-run to preview query
  ga4 gsc analytics run --config configs/mysite.yaml --dry-run

Valid Dimensions (max 3):
  - query: Search queries
  - page: Landing pages
  - country: Country codes (e.g., usa, gbr, fra)
  - device: Device types (desktop, mobile, tablet)
  - searchAppearance: How the result appeared (e.g., organic, news)
  - date: Date for trend analysis

Scope (--scope):
  - overall (default): all search results
  - generativeAi: clicks, impressions and CTR from generative AI features only.
    Data starts 2026-05-18. No position and no 'query' dimension. Search types:
    web, webMultimodal, discover.`,
}

var gscAnalyticsRunCmd = &cobra.Command{
	Use:   "run",
	Short: "Generate search analytics report",
	Long:  "Query search analytics data and generate a performance report.",
	RunE:  runGSCAnalytics,
}

func init() {
	gscCmd.AddCommand(gscAnalyticsCmd)
	gscAnalyticsCmd.AddCommand(gscAnalyticsRunCmd)

	// Site URL flag (optional if using config)
	gscAnalyticsRunCmd.Flags().StringVarP(&gscAnalyticsSite, "site", "s", "", "Site URL (sc-domain:example.com or https://example.com/)")

	// Config file flag (optional if using --site)
	gscAnalyticsRunCmd.Flags().StringVarP(&gscAnalyticsConfig, "config", "c", "", "Path to configuration file")

	// Days flag (default: 30 days)
	gscAnalyticsRunCmd.Flags().IntVarP(&gscAnalyticsDays, "days", "d", 28, "Number of days to query (1-180); 28 aligns with the diagnostic-command default")

	// Dimensions flag (default: query,page)
	gscAnalyticsRunCmd.Flags().StringVar(&gscAnalyticsDimensions, "dimensions", "query,page", "Dimensions to include (comma-separated, max 3)")

	// Row limit flag. Values above 25000 are fetched by paginating with StartRow.
	gscAnalyticsRunCmd.Flags().IntVarP(&gscAnalyticsRowLimit, "limit", "l", 1000, "Maximum rows to return (1-100000; auto-paginated in 25000-row pages)")

	// Format flag (default: table)
	gscAnalyticsRunCmd.Flags().StringVarP(&gscAnalyticsFormat, "format", "f", "table", "Output format: table, json, csv, or markdown")

	// Dry-run flag
	gscAnalyticsRunCmd.Flags().BoolVar(&gscAnalyticsDryRun, "dry-run", false, "Preview query without making API call")

	gscAnalyticsRunCmd.Flags().Float64Var(&gscAnalyticsMinPos, "min-position", 0, "Keep rows with average position >= this (applied over the fetched top rows)")
	gscAnalyticsRunCmd.Flags().Float64Var(&gscAnalyticsMaxPos, "max-position", 0, "Keep rows with average position <= this (applied over the fetched top rows)")
	gscAnalyticsRunCmd.Flags().Int64Var(&gscAnalyticsMinImpr, "min-impressions", 0, "Keep rows with at least this many impressions")
	gscAnalyticsRunCmd.Flags().StringVar(&gscAnalyticsType, "type", "", "Search type: web (default), image, video, news, discover, googleNews, webMultimodal")
	gscAnalyticsRunCmd.Flags().StringVar(&gscAnalyticsScope, "scope", "", "Scope: overall (default) or generativeAi (AI Overviews, AI Mode, Discover generative AI)")
}

// analyticsRowFilter builds the row filter from the flags that were set.
func analyticsRowFilter(cmd *cobra.Command) (gsc.RowFilter, error) {
	var f gsc.RowFilter
	if cmd.Flags().Changed("min-position") {
		v := gscAnalyticsMinPos
		f.MinPosition = &v
	}
	if cmd.Flags().Changed("max-position") {
		v := gscAnalyticsMaxPos
		f.MaxPosition = &v
	}
	if cmd.Flags().Changed("min-impressions") {
		v := gscAnalyticsMinImpr
		f.MinImpressions = &v
	}
	if f.MinPosition != nil && f.MaxPosition != nil && *f.MinPosition > *f.MaxPosition {
		return f, fmt.Errorf("--min-position (%g) is greater than --max-position (%g)", *f.MinPosition, *f.MaxPosition)
	}
	return f, nil
}

func runGSCAnalytics(cmd *cobra.Command, args []string) error {
	// Start from the flag values (each carries its own default). Config, when
	// provided, fills in values the user did NOT set explicitly on the command
	// line. An explicitly-set flag always wins over config — checked via
	// cmd.Flags().Changed — so `--days 90` is honoured even when the config
	// pins search_analytics.date_range.days.
	siteURL := gscAnalyticsSite
	days := gscAnalyticsDays
	dimensions := strings.Split(gscAnalyticsDimensions, ",")
	rowLimit := gscAnalyticsRowLimit
	dimensionsSet := cmd.Flags().Changed("dimensions")

	if gscAnalyticsConfig != "" {
		cfg, err := config.LoadConfig(gscAnalyticsConfig)
		if err != nil {
			color.Red("✗ Failed to load config: %v", err)
			return err
		}

		if cfg.SearchConsole == nil {
			color.Red("✗ No search_console configuration found in %s", gscAnalyticsConfig)
			return fmt.Errorf("missing search_console config")
		}

		// Site comes from config unless --site was given explicitly.
		if !cmd.Flags().Changed("site") {
			siteURL = cfg.SearchConsole.SiteURL
		}

		if sa := cfg.SearchConsole.SearchAnalytics; sa != nil {
			if !cmd.Flags().Changed("days") && sa.DateRange != nil && sa.DateRange.Days > 0 {
				days = sa.DateRange.Days
			}
			if !cmd.Flags().Changed("dimensions") && len(sa.Dimensions) > 0 {
				dimensions = sa.Dimensions
				dimensionsSet = true
			}
			// Row limit has no config field; the flag value (default or
			// explicit) always applies.
		}
	} else if siteURL == "" {
		color.Red("✗ Either --site or --config must be provided")
		return fmt.Errorf("missing site URL or config file")
	}

	// The generative AI report has no query dimension, so the default
	// query,page would always fail: fall back to page.
	if gscAnalyticsScope == gsc.ScopeGenerativeAI && !dimensionsSet {
		dimensions = []string{"page"}
	}

	// Trim whitespace from dimensions
	for i := range dimensions {
		dimensions[i] = strings.TrimSpace(dimensions[i])
	}

	// Validate inputs
	if err := gsc.ValidateAnalyticsParams(siteURL, days, dimensions, rowLimit); err != nil {
		color.Red("✗ Validation failed: %v", err)
		return err
	}
	if err := gsc.ValidateScope(gscAnalyticsScope, gscAnalyticsType, dimensions); err != nil {
		color.Red("✗ Validation failed: %v", err)
		return err
	}
	generativeAI := gscAnalyticsScope == gsc.ScopeGenerativeAI
	if generativeAI && (cmd.Flags().Changed("min-position") || cmd.Flags().Changed("max-position")) {
		err := fmt.Errorf("--min-position/--max-position need position data, which scope %s does not return", gsc.ScopeGenerativeAI)
		color.Red("✗ Validation failed: %v", err)
		return err
	}

	// Build date range
	rowFilter, err := analyticsRowFilter(cmd)
	if err != nil {
		color.Red("✗ Validation failed: %v", err)
		return err
	}

	startDate, endDate := gsc.BuildDateRange(days)

	// Build query
	query := &gsc.SearchAnalyticsQuery{
		SiteURL:    siteURL,
		StartDate:  startDate,
		EndDate:    endDate,
		Dimensions: dimensions,
		RowLimit:   rowLimit,
		DataState:  "final",
		Type:       gscAnalyticsType,
		Scope:      gscAnalyticsScope,
	}
	if generativeAI && startDate < gsc.GenerativeAIDataStart {
		_, _ = color.New(color.FgYellow).Fprintf(statusOut(gscAnalyticsFormat), "⚠ Generative AI data starts %s; earlier days return no rows\n", gsc.GenerativeAIDataStart)
	}

	// Dry-run mode
	if gscAnalyticsDryRun {
		displayAnalyticsDryRun(query)
		return nil
	}

	// Create client
	client, err := gsc.NewClient()
	if err != nil {
		color.Red("✗ Failed to create GSC client: %v", err)
		return err
	}
	defer func() { _ = client.Close() }()

	// Execute query
	statusf(gscAnalyticsFormat, "📊 Querying search analytics for %s...", siteURL)
	statusf(gscAnalyticsFormat, "📅 Date range: %s to %s (%d days)", startDate, endDate, days)
	statusf(gscAnalyticsFormat, "📈 Dimensions: %s\n", strings.Join(dimensions, ", "))

	report, err := client.QuerySearchAnalytics(query)
	if err != nil {
		color.Red("✗ Failed to query search analytics: %v", err)
		return err
	}
	// A truncated report's Aggregates only sum the returned rows; this adds
	// the query's totals with one extra request (none when not truncated).
	if totErr := client.AddSiteTotals(report, query); totErr != nil {
		fmt.Fprintf(os.Stderr, "⚠ Could not fetch site totals: %v\n", totErr)
	}
	if rowFilter.Active() {
		res := rowFilter.Apply(report)
		report.RowFilter = &res
	}
	if dt, quota, dtErr := gsc.DataThrough(client, siteURL, time.Now()); dtErr == nil {
		report.DataThrough = dt
		report.QuotaUsed = quota
	}

	// Display results based on format
	switch gscAnalyticsFormat {
	case "json":
		displayAnalyticsJSON(report)
	case "csv":
		displayAnalyticsCSV(report)
	case "markdown":
		displayAnalyticsMarkdown(report)
	default:
		if err := displayAnalyticsTable(report); err != nil {
			return err
		}
	}

	// Display summary and quota status
	if gscAnalyticsFormat == "table" || gscAnalyticsFormat == "markdown" {
		displayAnalyticsSummary(report)
		displayAnalyticsQuotaStatus(client)
	}

	return nil
}

func displayAnalyticsDryRun(query *gsc.SearchAnalyticsQuery) {
	color.Cyan("🔍 Dry-run mode - Preview of search analytics query")
	fmt.Println()

	color.White("Site URL:     %s", query.SiteURL)
	color.White("Date Range:   %s to %s", query.StartDate, query.EndDate)
	color.White("Dimensions:   %s", strings.Join(query.Dimensions, ", "))
	color.White("Row Limit:    %d", query.RowLimit)
	color.White("Data State:   %s", query.DataState)
	if query.Type != "" {
		color.White("Search Type:  %s", query.Type)
	}
	if query.Scope != "" {
		color.White("Scope:        %s", query.Scope)
	}

	if len(query.Filters) > 0 {
		fmt.Println()
		color.Yellow("Filters:")
		for i, filter := range query.Filters {
			color.Yellow("  %d. %s %s '%s'", i+1, filter.Dimension, filter.Operator, filter.Expression)
		}
	}

	fmt.Println()
	color.Blue("ℹ️  No API call made. Remove --dry-run to execute query.")
}

// analyticsColumns builds the column list from the report's dimensions plus
// the four fixed metric columns. Title-casing the dimension names matches the
// previous hand-rolled headers.
func analyticsColumns(report *gsc.SearchAnalyticsReport) []string {
	columns := make([]string, 0, len(report.Metadata.Dimensions)+4)
	for _, dim := range report.Metadata.Dimensions {
		columns = append(columns, cases.Title(language.English).String(dim))
	}
	return append(columns, "Clicks", "Impressions", "CTR", "Position")
}

// analyticsTableRow truncates long dimension values for terminal display and
// uses one-decimal precision on CTR and position.
func analyticsTableRow(row gsc.SearchAnalyticsRow) []string {
	cells := make([]string, 0, len(row.Keys)+4)
	for _, k := range row.Keys {
		if len(k) > 60 {
			cells = append(cells, k[:57]+"...")
		} else {
			cells = append(cells, k)
		}
	}
	return append(cells,
		fmt.Sprintf("%d", row.Clicks),
		fmt.Sprintf("%d", row.Impressions),
		fmt.Sprintf("%.1f%%", row.CTR*100),
		positionCell(row.Position, "%.1f"),
	)
}

// positionCell formats a position; 0 means the API returned none
// (generativeAi scope) and renders as "—".
func positionCell(pos float64, format string) string {
	if pos == 0 {
		return "—"
	}
	return fmt.Sprintf(format, pos)
}

// analyticsCSVRow keeps dimension values verbatim and emits CTR / position at
// full precision so downstream spreadsheet/BI tools can reformat.
func analyticsCSVRow(row gsc.SearchAnalyticsRow) []string {
	cells := make([]string, 0, len(row.Keys)+4)
	cells = append(cells, row.Keys...)
	return append(cells,
		fmt.Sprintf("%d", row.Clicks),
		fmt.Sprintf("%d", row.Impressions),
		fmt.Sprintf("%.6f", row.CTR),
		csvPosition(row.Position),
	)
}

// csvPosition leaves the cell empty when the API returned no position.
func csvPosition(pos float64) string {
	if pos == 0 {
		return ""
	}
	return fmt.Sprintf("%.2f", pos)
}

// analyticsMarkdownRow matches the table-mode precision; pipe escaping is
// handled inside the render package.
func analyticsMarkdownRow(row gsc.SearchAnalyticsRow) []string {
	cells := make([]string, 0, len(row.Keys)+4)
	cells = append(cells, row.Keys...)
	return append(cells,
		fmt.Sprintf("%d", row.Clicks),
		fmt.Sprintf("%d", row.Impressions),
		fmt.Sprintf("%.1f%%", row.CTR*100),
		positionCell(row.Position, "%.1f"),
	)
}

func displayAnalyticsTable(report *gsc.SearchAnalyticsReport) error {
	if report.TotalRows == 0 {
		color.Yellow("⚠ No data found for this query")
		return nil
	}
	return render.Render(os.Stdout, render.FormatTable, analyticsColumns(report), report.Rows, analyticsTableRow)
}

func displayAnalyticsJSON(report *gsc.SearchAnalyticsReport) {
	encoder := json.NewEncoder(os.Stdout)
	encoder.SetIndent("", "  ")
	_ = encoder.Encode(report)
}

func displayAnalyticsCSV(report *gsc.SearchAnalyticsReport) {
	_ = render.Render(os.Stdout, render.FormatCSV, analyticsColumns(report), report.Rows, analyticsCSVRow)
}

func displayAnalyticsMarkdown(report *gsc.SearchAnalyticsReport) {
	fmt.Println("# Search Analytics Report")
	fmt.Println()
	fmt.Printf("**Site:** %s  \n", report.SiteURL)
	fmt.Printf("**Period:** %s  \n", report.Period)
	fmt.Printf("**Dimensions:** %s  \n", strings.Join(report.Metadata.Dimensions, ", "))
	if report.Metadata.Scope != "" {
		fmt.Printf("**Scope:** %s  \n", report.Metadata.Scope)
	}
	fmt.Printf("**Generated:** %s  \n", report.Metadata.QueryDate.Format("2006-01-02 15:04:05"))
	fmt.Println()

	if report.TotalRows == 0 {
		fmt.Println("*No data found for this query*")
		return
	}

	fmt.Println("## Summary")
	fmt.Println()
	fmt.Printf("- **Total Rows:** %d\n", report.TotalRows)
	fmt.Printf("- **Total Clicks:** %d\n", report.Aggregates.TotalClicks)
	fmt.Printf("- **Total Impressions:** %d\n", report.Aggregates.TotalImpressions)
	fmt.Printf("- **Average CTR:** %.2f%%\n", report.Aggregates.AverageCTR*100)
	if !report.Metadata.PositionOmitted {
		fmt.Printf("- **Average Position:** %.1f\n", report.Aggregates.AveragePosition)
	}
	if note := truncationNote(report); note != "" {
		fmt.Println()
		fmt.Printf("*%s*\n", note)
	}
	fmt.Println()

	fmt.Println("## Results")
	fmt.Println()

	// Limit to top 50 rows for markdown readability.
	rows := report.Rows
	if len(rows) > 50 {
		rows = rows[:50]
	}
	_ = render.Render(os.Stdout, render.FormatMarkdown, analyticsColumns(report), rows, analyticsMarkdownRow)

	if report.TotalRows > 50 {
		fmt.Println()
		fmt.Printf("*Showing top 50 of %d total rows*\n", report.TotalRows)
	}
}

func displayAnalyticsSummary(report *gsc.SearchAnalyticsReport) {
	fmt.Println()
	color.Cyan("═══ Report Summary ═══")
	fmt.Printf("Period:         %s\n", report.Period)
	fmt.Printf("Total Rows:     %d\n", report.TotalRows)
	fmt.Printf("Total Clicks:   %s\n", color.GreenString("%d", report.Aggregates.TotalClicks))
	fmt.Printf("Total Impressions: %s\n", color.BlueString("%d", report.Aggregates.TotalImpressions))
	fmt.Printf("Average CTR:    %s\n", color.YellowString("%.2f%%", report.Aggregates.AverageCTR*100))
	if !report.Metadata.PositionOmitted {
		fmt.Printf("Avg Position:   %s\n", formatPosition(report.Aggregates.AveragePosition))
	}
	if note := truncationNote(report); note != "" {
		color.Yellow("⚠ %s", note)
	}
	fmt.Println()
}

// truncationNote is one line for table and markdown output when the rows hit
// --limit: the totals above only sum those rows. It quotes the site totals
// when they were fetched. Empty when the report is not truncated.
func truncationNote(report *gsc.SearchAnalyticsReport) string {
	if !report.Metadata.Truncated {
		return ""
	}
	note := fmt.Sprintf("Truncated at --limit %d: totals above sum only these rows.", report.Metadata.RowLimit)
	t := report.SiteTotals
	if t == nil {
		return note + " Raise --limit for more."
	}
	note += fmt.Sprintf(" Site totals (before row filters): %d clicks, %d impressions, %.2f%% CTR", t.Clicks, t.Impressions, t.CTR*100)
	if t.Position != nil {
		note += fmt.Sprintf(", position %.1f", *t.Position)
	}
	return note + "."
}

func displayAnalyticsQuotaStatus(client *gsc.Client) {
	used, limit, date := client.GetQuotaStatus()
	percentage := float64(used) / float64(limit) * 100
	remaining := limit - used

	color.Cyan("═══ Daily Quota Status ═══")
	fmt.Printf("Date:           %s\n", date)
	fmt.Printf("Queries Used:   %d / %d (%.1f%%)\n", used, limit, percentage)
	fmt.Printf("Remaining:      %d\n", remaining)
	fmt.Println()

	if percentage >= 95.0 {
		color.Red("🛑 Critical: Approaching daily quota limit!")
	} else if percentage >= 75.0 {
		color.Yellow("⚠️  Warning: %.0f%% of daily quota used", percentage)
	} else {
		color.Green("✓ Quota usage healthy")
	}
	fmt.Println()
}

func formatPosition(pos float64) string {
	// Color-code position (1-3 = green, 4-10 = yellow, 10+ = red)
	if pos <= 3.0 {
		return color.GreenString("%.1f", pos)
	} else if pos <= 10.0 {
		return color.YellowString("%.1f", pos)
	}
	return color.RedString("%.1f", pos)
}
