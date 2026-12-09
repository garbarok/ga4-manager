package gsc

import (
	"encoding/json"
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

	row := m["Rows"].([]any)[0].(map[string]any)
	if _, ok := row["Position"]; ok {
		t.Errorf("row has Position: %v", row)
	}
	if row["Clicks"] != float64(42) || row["CTR"] != 0.0336 || row["Keys"].([]any)[0] != "https://example.com/a" {
		t.Errorf("row lost metrics: %v", row)
	}
	agg := m["Aggregates"].(map[string]any)
	if _, ok := agg["AveragePosition"]; ok {
		t.Errorf("aggregates have AveragePosition: %v", agg)
	}
	if agg["TotalClicks"] != float64(42) {
		t.Errorf("aggregates lost metrics: %v", agg)
	}
	if meta := m["Metadata"].(map[string]any); meta["PositionOmitted"] != true || meta["Scope"] != ScopeGenerativeAI {
		t.Errorf("metadata: %v", meta)
	}
	if m["SiteURL"] != "sc-domain:example.com" || m["TotalRows"] != float64(1) {
		t.Errorf("top-level fields lost: %v", m)
	}
}

func TestReportJSON_WebKeepsPosition(t *testing.T) {
	for _, pos := range []float64{3.4, 0} {
		r := sampleReport("")
		r.Rows[0].Position, r.Aggregates.AveragePosition = pos, pos
		m := decode(t, r)

		row := m["Rows"].([]any)[0].(map[string]any)
		if row["Position"] != pos {
			t.Errorf("Position = %v, want %v", row["Position"], pos)
		}
		if agg := m["Aggregates"].(map[string]any); agg["AveragePosition"] != pos {
			t.Errorf("AveragePosition = %v, want %v", agg["AveragePosition"], pos)
		}
		if b, _ := json.Marshal(r); strings.Contains(string(b), "PositionOmitted") {
			t.Errorf("web report marks PositionOmitted: %s", b)
		}
	}
}

func TestReportJSON_EmptyRows(t *testing.T) {
	r := &SearchAnalyticsReport{Metadata: ReportMetadata{Scope: ScopeGenerativeAI, PositionOmitted: true}}
	if m := decode(t, r); m["Rows"] != nil {
		t.Errorf("Rows = %v, want null like the web scope", m["Rows"])
	}
}
