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
)

func TestValidateScope(t *testing.T) {
	cases := []struct {
		name, scope, typ string
		dims             []string
		wantErr          string
	}{
		{"default", "", "", []string{"query"}, ""},
		{"overall query", ScopeOverall, "image", []string{"query"}, ""},
		{"genai page", ScopeGenerativeAI, "", []string{"page"}, ""},
		{"genai discover", ScopeGenerativeAI, "discover", []string{"date"}, ""},
		{"genai multimodal", ScopeGenerativeAI, "webMultimodal", []string{"page"}, ""},
		{"genai query", ScopeGenerativeAI, "web", []string{"page", "query"}, "query-level"},
		{"genai image", ScopeGenerativeAI, "image", []string{"page"}, "supports only"},
		{"bad scope", "ai", "", []string{"page"}, "invalid scope"},
		{"bad type", "", "shopping", []string{"page"}, "invalid search type"},
	}
	for _, tc := range cases {
		t.Run(tc.name, func(t *testing.T) {
			err := ValidateScope(tc.scope, tc.typ, tc.dims)
			if tc.wantErr == "" && err != nil {
				t.Fatalf("unexpected error: %v", err)
			}
			if tc.wantErr != "" && (err == nil || !strings.Contains(err.Error(), tc.wantErr)) {
				t.Fatalf("want error containing %q, got %v", tc.wantErr, err)
			}
		})
	}
}

func TestIsPlatformProperty(t *testing.T) {
	if !IsPlatformProperty("sc-creator-profile:tiktok.com/user/xyz") {
		t.Error("creator profile not detected")
	}
	if IsPlatformProperty("sc-domain:example.com") {
		t.Error("domain property flagged as platform")
	}
}

// The generativeAi scope is sent over raw HTTP because the SDK lacks the
// field; check the body carries scope + type and the response maps to rows
// without position.
func TestQuerySearchAnalyticsGenerativeAIScope(t *testing.T) {
	var got map[string]any
	var gotPath string
	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		gotPath = r.URL.EscapedPath()
		b, _ := io.ReadAll(r.Body)
		_ = json.Unmarshal(b, &got)
		_, _ = w.Write([]byte(`{"rows":[{"keys":["https://example.com/a"],"clicks":420,"impressions":12500,"ctr":0.0336}],"responseAggregationType":"byPage"}`))
	}))
	defer srv.Close()

	ctx, cancel := context.WithCancel(context.Background())
	defer cancel()
	c := &Client{
		ctx:          ctx,
		cancel:       cancel,
		timeout:      5 * time.Second,
		rateLimiter:  rate.NewLimiter(rate.Inf, 1),
		logger:       slog.New(slog.NewTextHandler(io.Discard, nil)),
		quotaTracker: &QuotaTracker{currentDate: time.Now(), dailyLimit: 2000, warningThreshold: 1500, criticalThreshold: 1900},
		httpClient:   srv.Client(),
		basePath:     srv.URL + "/",
	}
	end := time.Now().AddDate(0, 0, -3).Format("2006-01-02")
	start := time.Now().AddDate(0, 0, -30).Format("2006-01-02")
	report, err := c.QuerySearchAnalytics(&SearchAnalyticsQuery{
		SiteURL: "sc-domain:example.com", StartDate: start, EndDate: end,
		Dimensions: []string{"page"}, RowLimit: 10, Type: "web", Scope: ScopeGenerativeAI,
	})
	if err != nil {
		t.Fatal(err)
	}
	if got["scope"] != ScopeGenerativeAI || got["type"] != "web" || got["rowLimit"] != float64(10) {
		t.Fatalf("unexpected body: %v", got)
	}
	if !strings.HasSuffix(gotPath, "/webmasters/v3/sites/sc-domain:example.com/searchAnalytics/query") {
		t.Fatalf("unexpected path: %s", gotPath)
	}
	if report.TotalRows != 1 || report.Rows[0].Clicks != 420 || report.Rows[0].Position != 0 {
		t.Fatalf("unexpected rows: %+v", report.Rows)
	}
	if !report.Metadata.PositionOmitted || report.Metadata.Scope != ScopeGenerativeAI {
		t.Fatalf("metadata not marked: %+v", report.Metadata)
	}
}
