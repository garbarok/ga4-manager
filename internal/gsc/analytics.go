package gsc

import (
	"encoding/json"
	"fmt"
	"strings"
	"time"

	"google.golang.org/api/searchconsole/v1"
)

// SearchAnalyticsQuery represents a search analytics query configuration
type SearchAnalyticsQuery struct {
	SiteURL    string                              // Site URL (sc-domain: or https://)
	StartDate  string                              // Start date (YYYY-MM-DD)
	EndDate    string                              // End date (YYYY-MM-DD)
	Dimensions []string                            // Dimensions: query, page, country, device, searchAppearance
	RowLimit   int                                 // Maximum rows to return (paginated in 25,000-row pages)
	Filters    []*searchconsole.ApiDimensionFilter // Filters to apply
	DataState  string                              // "all" or "final" (default: final)
	Type       string                              // Search type: web (default), image, video, news, discover, googleNews, webMultimodal
	Scope      string                              // "overall" (default) or "generativeAi"
}

// SearchAnalyticsReport represents the result of a search analytics query
type SearchAnalyticsReport struct {
	Period     string                   `json:"period"`     // Date range description (e.g., "2024-11-01 to 2024-11-30")
	SiteURL    string                   `json:"site_url"`   // Site URL that was queried
	Rows       []SearchAnalyticsRow     `json:"rows"`       // Individual result rows
	TotalRows  int                      `json:"total_rows"` // Total number of rows returned
	Aggregates SearchAnalyticsAggregate `json:"aggregates"` // Aggregated totals
	Metadata   ReportMetadata           `json:"metadata"`   // Query metadata
	QuotaUsed  int                      `json:"quota_used"` // GSC API quota used by the client after this call
	// DataThrough is the last date with final data (YYYY-MM-DD); empty when unknown.
	DataThrough string `json:"data_through,omitempty"`
	// RowFilter is set when position/impression filters were applied.
	RowFilter *RowFilterResult `json:"row_filter,omitempty"`
	// SiteTotals is set when Metadata.Truncated: the query's totals from one
	// extra request without dimensions. Aggregates only sum the returned rows.
	SiteTotals *SiteTotals `json:"site_totals,omitempty"`
}

// SiteTotals are the totals for a query's site, date range, search type,
// scope and dimension filters, from a request with no dimensions. They can
// differ from the sum of by-page or by-query rows: Search Console aggregates
// by property there and drops anonymized queries from by-query rows.
type SiteTotals struct {
	Clicks      int64   `json:"clicks"`
	Impressions int64   `json:"impressions"`
	CTR         float64 `json:"ctr"`
	// Position is nil when the API returns none (generativeAi scope).
	Position *float64 `json:"position,omitempty"`
	// BeforeRowFilter is always true: the --min-position, --max-position and
	// --min-impressions filters apply to rows, never to these totals.
	BeforeRowFilter bool `json:"before_row_filter"`
}

// SearchAnalyticsRow represents a single row in the search analytics results
type SearchAnalyticsRow struct {
	Keys        []string `json:"keys"`        // Values for each dimension (e.g., query text, page URL, country code)
	Clicks      int64    `json:"clicks"`      // Number of clicks
	Impressions int64    `json:"impressions"` // Number of impressions
	CTR         float64  `json:"ctr"`         // Click-through rate (clicks/impressions)
	Position    float64  `json:"position"`    // Average position in search results
}

// SearchAnalyticsAggregate contains aggregated metrics across all rows
type SearchAnalyticsAggregate struct {
	TotalClicks      int64   `json:"total_clicks"`      // Total clicks across all rows
	TotalImpressions int64   `json:"total_impressions"` // Total impressions across all rows
	AverageCTR       float64 `json:"average_ctr"`       // Average CTR across all rows
	AveragePosition  float64 `json:"average_position"`  // Average position across all rows
}

// MarshalJSON drops Position from rows and AveragePosition from aggregates
// when Metadata.PositionOmitted is set (generativeAi scope): the API returns
// no position there, and a 0 would read as a real ranking.
func (r SearchAnalyticsReport) MarshalJSON() ([]byte, error) {
	type plain SearchAnalyticsReport
	if !r.Metadata.PositionOmitted {
		return json.Marshal(plain(r))
	}
	type row struct {
		Keys        []string `json:"keys"`
		Clicks      int64    `json:"clicks"`
		Impressions int64    `json:"impressions"`
		CTR         float64  `json:"ctr"`
	}
	type aggregate struct {
		TotalClicks      int64   `json:"total_clicks"`
		TotalImpressions int64   `json:"total_impressions"`
		AverageCTR       float64 `json:"average_ctr"`
	}
	var rows []row
	if r.Rows != nil {
		rows = make([]row, len(r.Rows))
		for i, x := range r.Rows {
			rows[i] = row{Keys: x.Keys, Clicks: x.Clicks, Impressions: x.Impressions, CTR: x.CTR}
		}
	}
	return json.Marshal(struct {
		plain
		Rows       []row     `json:"rows"`
		Aggregates aggregate `json:"aggregates"`
	}{
		plain: plain(r),
		Rows:  rows,
		Aggregates: aggregate{
			TotalClicks:      r.Aggregates.TotalClicks,
			TotalImpressions: r.Aggregates.TotalImpressions,
			AverageCTR:       r.Aggregates.AverageCTR,
		},
	})
}

// ReportMetadata contains metadata about the query execution
type ReportMetadata struct {
	QueryDate   time.Time `json:"query_date"`            // When the query was executed
	StartDate   string    `json:"start_date"`            // Query start date
	EndDate     string    `json:"end_date"`              // Query end date
	Dimensions  []string  `json:"dimensions"`            // Dimensions requested
	RowLimit    int       `json:"row_limit"`             // Row limit applied
	FilterCount int       `json:"filter_count"`          // Number of filters applied
	SearchType  string    `json:"search_type,omitempty"` // Search type queried (empty = web)
	Scope       string    `json:"scope,omitempty"`       // Scope queried (empty = overall)
	// PositionOmitted is true when the API returns no position (generativeAi
	// scope): Position and AveragePosition are then 0 and carry no meaning.
	PositionOmitted bool `json:"position_omitted,omitempty"`
	// Truncated is true when the API returned RowLimit rows (before any row
	// filter), so more rows may exist and Aggregates undercount the query.
	Truncated bool `json:"truncated,omitempty"`
}

// maxRowsPerPage is the maximum number of rows the GSC Search Analytics API
// returns in a single request. Larger row limits are satisfied by paginating
// with StartRow inside QuerySearchAnalytics.
const maxRowsPerPage = 25000

// maxTotalRows caps how many rows a single QuerySearchAnalytics call will
// paginate through. It is a safety bound on quota/time, well above the row
// count of any normal property.
const maxTotalRows = 100000

// ValidDimensions lists all valid Search Console dimensions
var ValidDimensions = map[string]bool{
	"query":            true,
	"page":             true,
	"country":          true,
	"device":           true,
	"searchAppearance": true,
	"date":             true, // Can be used for trend analysis
}

// ValidFilterOperators lists all valid filter operators
var ValidFilterOperators = map[string]bool{
	"equals":         true,
	"notEquals":      true,
	"contains":       true,
	"notContains":    true,
	"includingRegex": true,
	"excludingRegex": true,
}

// QuerySearchAnalytics executes a search analytics query and returns the results
func (c *Client) QuerySearchAnalytics(query *SearchAnalyticsQuery) (*SearchAnalyticsReport, error) {
	c.logger.Debug("executing search analytics query",
		"site_url", query.SiteURL,
		"start_date", query.StartDate,
		"end_date", query.EndDate,
		"dimensions", strings.Join(query.Dimensions, ","),
		"row_limit", query.RowLimit,
	)

	// Validate query parameters
	if err := c.validateSearchQuery(query); err != nil {
		return nil, fmt.Errorf("invalid search query: %w", err)
	}

	// Build dimension filter groups once; they are reused across pages.
	var filterGroups []*searchconsole.ApiDimensionFilterGroup
	if len(query.Filters) > 0 {
		filterGroups = []*searchconsole.ApiDimensionFilterGroup{{Filters: query.Filters}}
	}

	c.logger.Info("querying search analytics",
		"site_url", query.SiteURL,
		"date_range", fmt.Sprintf("%s to %s", query.StartDate, query.EndDate),
	)

	// Page through results with StartRow until we have collected RowLimit rows
	// or the API returns a short (final) page. A single GSC request returns at
	// most maxRowsPerPage rows, so larger limits require pagination.
	aggregated := &searchconsole.SearchAnalyticsQueryResponse{}
	startRow := int64(0)
	for {
		remaining := query.RowLimit - len(aggregated.Rows)
		if remaining <= 0 {
			break
		}
		pageSize := remaining
		if pageSize > maxRowsPerPage {
			pageSize = maxRowsPerPage
		}

		request := &searchconsole.SearchAnalyticsQueryRequest{
			StartDate:             query.StartDate,
			EndDate:               query.EndDate,
			Dimensions:            query.Dimensions,
			RowLimit:              int64(pageSize),
			StartRow:              startRow,
			DataState:             query.DataState,
			DimensionFilterGroups: filterGroups,
			Type:                  query.Type,
		}

		response, err := c.queryPage(query, request)
		if err != nil {
			c.logger.Error("search analytics query failed",
				"site_url", query.SiteURL,
				"start_row", startRow,
				"error", err,
			)
			return nil, fmt.Errorf("search analytics query failed for %s: %w", query.SiteURL, err)
		}

		aggregated.Rows = append(aggregated.Rows, response.Rows...)

		// A short page means there are no more rows to fetch.
		if len(response.Rows) < pageSize {
			break
		}
		startRow += int64(len(response.Rows))
	}

	c.logger.Info("search analytics query completed",
		"site_url", query.SiteURL,
		"rows_returned", len(aggregated.Rows),
	)

	// Transform aggregated API rows to our report format
	report := c.transformSearchAnalyticsResponse(query, aggregated)

	return report, nil
}

// queryPage runs one Search Analytics request. Each request is a separate
// API call, so it accounts for quota and the rate limit.
func (c *Client) queryPage(query *SearchAnalyticsQuery, request *searchconsole.SearchAnalyticsQueryRequest) (*searchconsole.SearchAnalyticsQueryResponse, error) {
	if err := c.useQuota(); err != nil {
		return nil, fmt.Errorf("quota check failed: %w", err)
	}
	if err := c.waitForRateLimit("QuerySearchAnalytics"); err != nil {
		return nil, fmt.Errorf("rate limit wait failed: %w", err)
	}
	if query.Scope != "" && query.Scope != ScopeOverall {
		return c.queryScopedPage(query.SiteURL, query.Scope, request)
	}
	return c.service.Searchanalytics.Query(query.SiteURL, request).Context(c.ctx).Do()
}

// QuerySiteTotals returns the totals for query (site, dates, data state,
// search type, scope and dimension filters) with one request and no
// dimensions. Use it when a report is Truncated: then Aggregates only sum the
// returned rows.
func (c *Client) QuerySiteTotals(query *SearchAnalyticsQuery) (*SiteTotals, error) {
	if err := c.validateSearchQuery(query); err != nil {
		return nil, fmt.Errorf("invalid search query: %w", err)
	}
	request := &searchconsole.SearchAnalyticsQueryRequest{
		StartDate: query.StartDate,
		EndDate:   query.EndDate,
		RowLimit:  1,
		DataState: query.DataState,
		Type:      query.Type,
	}
	if len(query.Filters) > 0 {
		request.DimensionFilterGroups = []*searchconsole.ApiDimensionFilterGroup{{Filters: query.Filters}}
	}
	response, err := c.queryPage(query, request)
	if err != nil {
		return nil, fmt.Errorf("site totals query failed for %s: %w", query.SiteURL, err)
	}
	totals := &SiteTotals{BeforeRowFilter: true}
	if len(response.Rows) == 0 {
		return totals, nil
	}
	row := response.Rows[0]
	totals.Clicks = int64(row.Clicks)
	totals.Impressions = int64(row.Impressions)
	totals.CTR = row.Ctr
	if query.Scope != ScopeGenerativeAI {
		pos := row.Position
		totals.Position = &pos
	}
	return totals, nil
}

// AddSiteTotals sets report.SiteTotals when the report is Truncated, using
// one extra request. A report that is not truncated holds every row, so its
// Aggregates already are the totals (by page or query, see SiteTotals) and no
// request is made. Call it before applying a RowFilter.
func (c *Client) AddSiteTotals(report *SearchAnalyticsReport, query *SearchAnalyticsQuery) error {
	if !report.Metadata.Truncated {
		return nil
	}
	totals, err := c.QuerySiteTotals(query)
	if err != nil {
		return err
	}
	report.SiteTotals = totals
	return nil
}

// transformSearchAnalyticsResponse converts the API response to our report format
func (c *Client) transformSearchAnalyticsResponse(query *SearchAnalyticsQuery, response *searchconsole.SearchAnalyticsQueryResponse) *SearchAnalyticsReport {
	report := &SearchAnalyticsReport{
		Period:  fmt.Sprintf("%s to %s", query.StartDate, query.EndDate),
		SiteURL: query.SiteURL,
		Rows:    make([]SearchAnalyticsRow, 0, len(response.Rows)),
		Metadata: ReportMetadata{
			QueryDate:       time.Now(),
			StartDate:       query.StartDate,
			EndDate:         query.EndDate,
			Dimensions:      query.Dimensions,
			RowLimit:        query.RowLimit,
			FilterCount:     len(query.Filters),
			SearchType:      query.Type,
			Scope:           query.Scope,
			PositionOmitted: query.Scope == ScopeGenerativeAI,
			Truncated:       query.RowLimit > 0 && len(response.Rows) >= query.RowLimit,
		},
	}

	// Transform each row
	var totalClicks, totalImpressions int64
	var totalCTR, totalPosition float64

	for _, apiRow := range response.Rows {
		row := SearchAnalyticsRow{
			Keys:        apiRow.Keys,
			Clicks:      int64(apiRow.Clicks),
			Impressions: int64(apiRow.Impressions),
			CTR:         apiRow.Ctr,
			Position:    apiRow.Position,
		}

		report.Rows = append(report.Rows, row)

		// Accumulate for aggregates
		totalClicks += row.Clicks
		totalImpressions += row.Impressions
		totalCTR += row.CTR
		totalPosition += row.Position
	}

	report.TotalRows = len(report.Rows)

	// Calculate aggregates
	if report.TotalRows > 0 {
		report.Aggregates = SearchAnalyticsAggregate{
			TotalClicks:      totalClicks,
			TotalImpressions: totalImpressions,
			AverageCTR:       totalCTR / float64(report.TotalRows),
			AveragePosition:  totalPosition / float64(report.TotalRows),
		}
	}

	report.QuotaUsed, _, _ = c.GetQuotaStatus()
	return report
}

// BuildDateRange creates start and end dates for the last N days
// Returns dates in YYYY-MM-DD format required by Search Console API
func BuildDateRange(days int) (startDate, endDate string) {
	now := time.Now()

	// End date is yesterday (Search Console data is usually 2-3 days behind)
	end := now.AddDate(0, 0, -1)

	// Start date is N days before end date
	start := end.AddDate(0, 0, -(days - 1))

	startDate = start.Format("2006-01-02")
	endDate = end.Format("2006-01-02")

	return startDate, endDate
}

// BuildDateRangeExact creates start and end dates for specific dates
// Useful for custom date ranges
func BuildDateRangeExact(startDate, endDate time.Time) (string, string) {
	return startDate.Format("2006-01-02"), endDate.Format("2006-01-02")
}

// ValidateDimensions checks if all provided dimensions are valid
func ValidateDimensions(dimensions []string) error {
	if len(dimensions) == 0 {
		return fmt.Errorf("at least one dimension is required")
	}

	if len(dimensions) > 3 {
		return fmt.Errorf("maximum 3 dimensions allowed (GSC API limit), got %d", len(dimensions))
	}

	for _, dim := range dimensions {
		if !ValidDimensions[dim] {
			validDims := make([]string, 0, len(ValidDimensions))
			for d := range ValidDimensions {
				validDims = append(validDims, d)
			}
			return fmt.Errorf("invalid dimension '%s': must be one of %v", dim, validDims)
		}
	}

	return nil
}

// ValidateAnalyticsParams validates the inputs for a search analytics query:
// a non-empty site URL, a lookback window of 1-180 days, valid dimensions, and a
// row limit of 1-maxTotalRows (paginated in maxRowsPerPage chunks). It is the
// canonical entry point for CLI input validation.
func ValidateAnalyticsParams(siteURL string, days int, dimensions []string, rowLimit int) error {
	if siteURL == "" {
		return fmt.Errorf("site URL is required")
	}

	if days < 1 || days > 180 {
		return fmt.Errorf("days must be between 1 and 180, got %d", days)
	}

	if err := ValidateDimensions(dimensions); err != nil {
		return err
	}

	if rowLimit < 1 || rowLimit > maxTotalRows {
		return fmt.Errorf("row limit must be between 1 and %d, got %d", maxTotalRows, rowLimit)
	}

	return nil
}

// ValidateFilterOperator checks if a filter operator is valid
func ValidateFilterOperator(operator string) error {
	if !ValidFilterOperators[operator] {
		validOps := make([]string, 0, len(ValidFilterOperators))
		for op := range ValidFilterOperators {
			validOps = append(validOps, op)
		}
		return fmt.Errorf("invalid filter operator '%s': must be one of %v", operator, validOps)
	}
	return nil
}

// ValidateDateRange checks if a date range is valid
func ValidateDateRange(startDate, endDate string) error {
	// Parse dates
	start, err := time.Parse("2006-01-02", startDate)
	if err != nil {
		return fmt.Errorf("invalid start date format '%s': must be YYYY-MM-DD", startDate)
	}

	end, err := time.Parse("2006-01-02", endDate)
	if err != nil {
		return fmt.Errorf("invalid end date format '%s': must be YYYY-MM-DD", endDate)
	}

	// End date must be after start date
	if end.Before(start) {
		return fmt.Errorf("end date %s must be after start date %s", endDate, startDate)
	}

	// Check if dates are in the future
	now := time.Now()
	if start.After(now) {
		return fmt.Errorf("start date %s cannot be in the future", startDate)
	}
	if end.After(now) {
		return fmt.Errorf("end date %s cannot be in the future", endDate)
	}

	// Check 16-month limit (Search Console limitation)
	maxHistory := now.AddDate(0, -16, 0)
	if start.Before(maxHistory) {
		return fmt.Errorf("start date %s exceeds 16-month history limit (earliest: %s)",
			startDate, maxHistory.Format("2006-01-02"))
	}

	return nil
}

// validateSearchQuery performs comprehensive validation on a search analytics query
func (c *Client) validateSearchQuery(query *SearchAnalyticsQuery) error {
	// Validate site URL
	if query.SiteURL == "" {
		return fmt.Errorf("site URL is required")
	}

	// Validate date range
	if err := ValidateDateRange(query.StartDate, query.EndDate); err != nil {
		return err
	}

	// Validate dimensions
	if err := ValidateDimensions(query.Dimensions); err != nil {
		return err
	}

	if err := ValidateScope(query.Scope, query.Type, query.Dimensions); err != nil {
		return err
	}

	// Validate row limit
	if query.RowLimit <= 0 {
		return fmt.Errorf("row limit must be greater than 0")
	}
	if query.RowLimit > maxTotalRows {
		return fmt.Errorf("row limit cannot exceed %d, got %d", maxTotalRows, query.RowLimit)
	}

	// Validate filters (if any)
	for i, filter := range query.Filters {
		if filter.Dimension == "" {
			return fmt.Errorf("filter %d: dimension is required", i)
		}
		if !ValidDimensions[filter.Dimension] {
			return fmt.Errorf("filter %d: invalid dimension '%s'", i, filter.Dimension)
		}
		if filter.Operator == "" {
			return fmt.Errorf("filter %d: operator is required", i)
		}
		if err := ValidateFilterOperator(filter.Operator); err != nil {
			return fmt.Errorf("filter %d: %w", i, err)
		}
		if filter.Expression == "" {
			return fmt.Errorf("filter %d: expression is required", i)
		}
	}

	// Set default data state if not provided
	if query.DataState == "" {
		query.DataState = "final" // Use final data by default (fully processed)
	}

	return nil
}

// CreateFilter is a helper to create a dimension filter
func CreateFilter(dimension, operator, expression string) *searchconsole.ApiDimensionFilter {
	return &searchconsole.ApiDimensionFilter{
		Dimension:  dimension,
		Operator:   operator,
		Expression: expression,
	}
}

// GetTopQueries is a convenience method to get top search queries
func (c *Client) GetTopQueries(siteURL string, days, limit int) (*SearchAnalyticsReport, error) {
	startDate, endDate := BuildDateRange(days)

	query := &SearchAnalyticsQuery{
		SiteURL:    siteURL,
		StartDate:  startDate,
		EndDate:    endDate,
		Dimensions: []string{"query"},
		RowLimit:   limit,
		DataState:  "final",
	}

	return c.QuerySearchAnalytics(query)
}

// GetTopPages is a convenience method to get top landing pages
func (c *Client) GetTopPages(siteURL string, days, limit int) (*SearchAnalyticsReport, error) {
	startDate, endDate := BuildDateRange(days)

	query := &SearchAnalyticsQuery{
		SiteURL:    siteURL,
		StartDate:  startDate,
		EndDate:    endDate,
		Dimensions: []string{"page"},
		RowLimit:   limit,
		DataState:  "final",
	}

	return c.QuerySearchAnalytics(query)
}

// GetDeviceBreakdown is a convenience method to get device-specific metrics
func (c *Client) GetDeviceBreakdown(siteURL string, days int) (*SearchAnalyticsReport, error) {
	startDate, endDate := BuildDateRange(days)

	query := &SearchAnalyticsQuery{
		SiteURL:    siteURL,
		StartDate:  startDate,
		EndDate:    endDate,
		Dimensions: []string{"device"},
		RowLimit:   10, // Desktop, Mobile, Tablet
		DataState:  "final",
	}

	return c.QuerySearchAnalytics(query)
}

// GetCountryBreakdown is a convenience method to get country-specific metrics
func (c *Client) GetCountryBreakdown(siteURL string, days, limit int) (*SearchAnalyticsReport, error) {
	startDate, endDate := BuildDateRange(days)

	query := &SearchAnalyticsQuery{
		SiteURL:    siteURL,
		StartDate:  startDate,
		EndDate:    endDate,
		Dimensions: []string{"country"},
		RowLimit:   limit,
		DataState:  "final",
	}

	return c.QuerySearchAnalytics(query)
}
