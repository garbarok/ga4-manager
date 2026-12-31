package gsc

import (
	"encoding/json"
	"regexp"
	"strings"
	"testing"
)

func sampleReport(scope string) *SearchAnalyticsReport {
	return &SearchAnalyticsReport{
		SiteURL:   "sc-domain:example.com",
		TotalRows: 1,
		Rows: []SearchAnalyticsRow{
			{Keys: []string{"https://example.com/a"}, Clicks: 42, Impressions: 1250, CTR: 0.0336, Position: 3.4},
		},
		Aggregates: SearchAnalyticsAggregate{TotalClicks: 42, TotalImpressions: 1250, AverageCTR: 0.0336, AveragePosition: 3.4},
		Metadata:   ReportMetadata{Dimensions: []string{"page"}, Scope: scope, PositionOmitted: scope == ScopeGenerativeAI},
	}
}

func decode(t *testing.T, v any) map[string]any {
	t.Helper()
	b, err := json.Marshal(v)
	if err != nil {
		t.Fatal(err)
	}
	t.Logf("%s", b)
	var m map[string]any
	if err := json.Unmarshal(b, &m); err != nil {
		t.Fatal(err)
	}
	return m
}

func TestReportJSON_GenerativeAIOmitsPosition(t *testing.T) {
	r := sampleReport(ScopeGenerativeAI)
	r.Rows[0].Position, r.Aggregates.AveragePosition = 0, 0
	m := decode(t, r)

	row := m["rows"].([]any)[0].(map[string]any)
	if _, ok := row["position"]; ok {
		t.Errorf("row has position: %v", row)
	}
	if row["clicks"] != float64(42) || row["ctr"] != 0.0336 || row["keys"].([]any)[0] != "https://example.com/a" {
		t.Errorf("row lost metrics: %v", row)
	}
	agg := m["aggregates"].(map[string]any)
	if _, ok := agg["average_position"]; ok {
		t.Errorf("aggregates have AveragePosition: %v", agg)
	}
	if agg["total_clicks"] != float64(42) {
		t.Errorf("aggregates lost metrics: %v", agg)
	}
	if meta := m["metadata"].(map[string]any); meta["position_omitted"] != true || meta["scope"] != ScopeGenerativeAI {
		t.Errorf("metadata: %v", meta)
	}
	if m["site_url"] != "sc-domain:example.com" || m["total_rows"] != float64(1) {
		t.Errorf("top-level fields lost: %v", m)
	}
}

func TestReportJSON_WebKeepsPosition(t *testing.T) {
	for _, pos := range []float64{3.4, 0} {
		r := sampleReport("")
		r.Rows[0].Position, r.Aggregates.AveragePosition = pos, pos
		m := decode(t, r)

		row := m["rows"].([]any)[0].(map[string]any)
		if row["position"] != pos {
			t.Errorf("Position = %v, want %v", row["position"], pos)
		}
		if agg := m["aggregates"].(map[string]any); agg["average_position"] != pos {
			t.Errorf("AveragePosition = %v, want %v", agg["average_position"], pos)
		}
		if b, _ := json.Marshal(r); strings.Contains(string(b), "position_omitted") {
			t.Errorf("web report marks PositionOmitted: %s", b)
		}
	}
}

func TestReportJSON_EmptyRows(t *testing.T) {
	r := &SearchAnalyticsReport{Metadata: ReportMetadata{Scope: ScopeGenerativeAI, PositionOmitted: true}}
	if m := decode(t, r); m["rows"] != nil {
		t.Errorf("Rows = %v, want null like the web scope", m["rows"])
	}
}

// TestReportJSON_SnakeCaseKeys keeps every key of the JSON report snake_case,
// so consumers never see Aggregates next to site_totals.
func TestReportJSON_SnakeCaseKeys(t *testing.T) {
	pos := 7.5
	for _, scope := range []string{"", ScopeGenerativeAI} {
		r := sampleReport(scope)
		r.Metadata.Truncated = true
		r.Metadata.SearchType = "web"
		r.DataThrough = "2026-12-01"
		r.SiteTotals = &SiteTotals{Clicks: 1, Impressions: 2, CTR: 0.5, Position: &pos, BeforeRowFilter: true}
		minPos := 3.0
		r.RowFilter = &RowFilterResult{RowFilter: RowFilter{MinPosition: &minPos}, RowsConsidered: 1, RowsKept: 1}
		var walk func(path string, v any)
		walk = func(path string, v any) {
			switch x := v.(type) {
			case map[string]any:
				for k, child := range x {
					if !snakeCase.MatchString(k) {
						t.Errorf("scope %q: key %s.%s is not snake_case", scope, path, k)
					}
					walk(path+"."+k, child)
				}
			case []any:
				for _, child := range x {
					walk(path+"[]", child)
				}
			}
		}
		walk("", decode(t, r))
	}
}

var snakeCase = regexp.MustCompile(`^[a-z][a-z0-9_]*$`)
