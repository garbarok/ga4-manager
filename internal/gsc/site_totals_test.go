package gsc

import (
	"context"
	"encoding/json"
	"io"
	"log/slog"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"
	"time"

	"golang.org/x/time/rate"
	"google.golang.org/api/option"
	"google.golang.org/api/searchconsole/v1"
)

// fakeSearchAnalytics answers by-page requests with three rows and
// dimensionless requests with one totals row. It records each request body.
func fakeSearchAnalytics(t *testing.T, withPosition bool) (*Client, *[]map[string]any) {
	t.Helper()
	var requests []map[string]any
	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		var body map[string]any
		b, _ := io.ReadAll(r.Body)
		_ = json.Unmarshal(b, &body)
		requests = append(requests, body)
		pos := ""
		if withPosition {
			pos = `,"position":7.5`
		}
		if dims, _ := body["dimensions"].([]any); len(dims) == 0 {
			_, _ = w.Write([]byte(`{"rows":[{"clicks":120,"impressions":9000,"ctr":0.0133` + pos + `}]}`))
			return
		}
		_, _ = w.Write([]byte(`{"rows":[
			{"keys":["/a"],"clicks":6,"impressions":100,"ctr":0.06` + pos + `},
			{"keys":["/b"],"clicks":4,"impressions":80,"ctr":0.05` + pos + `},
			{"keys":["/c"],"clicks":3,"impressions":60,"ctr":0.05` + pos + `}]}`))
	}))
	t.Cleanup(srv.Close)

	ctx, cancel := context.WithCancel(context.Background())
	t.Cleanup(cancel)
	svc, err := searchconsole.NewService(ctx, option.WithEndpoint(srv.URL+"/"), option.WithHTTPClient(srv.Client()))
	if err != nil {
		t.Fatal(err)
	}
	return &Client{
		ctx:          ctx,
		cancel:       cancel,
		service:      svc,
		timeout:      5 * time.Second,
		rateLimiter:  rate.NewLimiter(rate.Inf, 1),
		logger:       slog.New(slog.NewTextHandler(io.Discard, nil)),
		quotaTracker: &QuotaTracker{currentDate: time.Now(), dailyLimit: 2000, warningThreshold: 1500, criticalThreshold: 1900},
		httpClient:   srv.Client(),
		basePath:     srv.URL + "/",
	}, &requests
}

func totalsQuery(limit int, scope string) *SearchAnalyticsQuery {
	start, end := BuildDateRange(28)
	return &SearchAnalyticsQuery{
		SiteURL: "sc-domain:example.com", StartDate: start, EndDate: end,
		Dimensions: []string{"page"}, RowLimit: limit, Type: "web", Scope: scope,
		Filters: []*searchconsole.ApiDimensionFilter{CreateFilter("country", "equals", "esp")},
	}
}

func TestAddSiteTotals_Truncated(t *testing.T) {
	c, requests := fakeSearchAnalytics(t, true)
	q := totalsQuery(3, "")
	report, err := c.QuerySearchAnalytics(q)
	if err != nil {
		t.Fatal(err)
	}
	if !report.Metadata.Truncated {
		t.Fatal("3 rows at --limit 3 not marked Truncated")
	}
	if report.Aggregates.TotalClicks != 13 {
		t.Fatalf("Aggregates.TotalClicks = %d, want the row sum 13", report.Aggregates.TotalClicks)
	}
	if err := c.AddSiteTotals(report, q); err != nil {
		t.Fatal(err)
	}

	if len(*requests) != 2 {
		t.Fatalf("requests = %d, want 2 (rows + one totals request)", len(*requests))
	}
	tot := (*requests)[1]
	if dims, ok := tot["dimensions"]; ok && len(dims.([]any)) > 0 {
		t.Errorf("totals request has dimensions: %v", tot)
	}
	if tot["type"] != "web" || tot["startDate"] != q.StartDate || tot["endDate"] != q.EndDate || tot["dimensionFilterGroups"] == nil {
		t.Errorf("totals request lost the query's type, dates or filters: %v", tot)
	}

	got := report.SiteTotals
	if got == nil || got.Clicks != 120 || got.Impressions != 9000 || got.CTR != 0.0133 || got.Position == nil || *got.Position != 7.5 || !got.BeforeRowFilter {
		t.Fatalf("SiteTotals = %+v", got)
	}
	if report.Aggregates.TotalClicks != 13 {
		t.Errorf("Aggregates changed: %+v", report.Aggregates)
	}

	b, _ := json.Marshal(report)
	t.Logf("%s", b)
	for _, want := range []string{`"truncated":true`, `"site_totals":{"clicks":120,"impressions":9000,"ctr":0.0133,"position":7.5,"before_row_filter":true}`, `"total_clicks":13`} {
		if !strings.Contains(string(b), want) {
			t.Errorf("JSON lacks %s", want)
		}
	}
}

func TestAddSiteTotals_NotTruncated(t *testing.T) {
	c, requests := fakeSearchAnalytics(t, true)
	q := totalsQuery(10, "")
	report, err := c.QuerySearchAnalytics(q)
	if err != nil {
		t.Fatal(err)
	}
	if err := c.AddSiteTotals(report, q); err != nil {
		t.Fatal(err)
	}
	if report.Metadata.Truncated || report.SiteTotals != nil {
		t.Fatalf("Truncated=%v SiteTotals=%+v, want neither", report.Metadata.Truncated, report.SiteTotals)
	}
	if len(*requests) != 1 {
		t.Fatalf("requests = %d, want 1 (no totals request)", len(*requests))
	}
	b, _ := json.Marshal(report)
	if strings.Contains(string(b), "site_totals") || strings.Contains(string(b), "truncated") {
		t.Errorf("JSON shape changed for a complete result: %s", b)
	}
}

func TestAddSiteTotals_GenerativeAIOmitsPosition(t *testing.T) {
	c, requests := fakeSearchAnalytics(t, false)
	q := totalsQuery(3, ScopeGenerativeAI)
	report, err := c.QuerySearchAnalytics(q)
	if err != nil {
		t.Fatal(err)
	}
	if err := c.AddSiteTotals(report, q); err != nil {
		t.Fatal(err)
	}
	if (*requests)[1]["scope"] != ScopeGenerativeAI {
		t.Errorf("totals request lost the scope: %v", (*requests)[1])
	}
	if report.SiteTotals == nil || report.SiteTotals.Position != nil {
		t.Fatalf("SiteTotals = %+v, want totals without position", report.SiteTotals)
	}
	b, _ := json.Marshal(report)
	t.Logf("%s", b)
	if strings.Contains(string(b), "osition\":") {
		t.Errorf("generativeAi JSON has a position: %s", b)
	}
	if !strings.Contains(string(b), `"site_totals":{"clicks":120`) {
		t.Errorf("generativeAi JSON lacks site_totals: %s", b)
	}
}
