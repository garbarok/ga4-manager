package cmd

import (
	"testing"

	"github.com/garbarok/ga4-manager/internal/gsc"
)

func TestTruncationNote(t *testing.T) {
	pos := 7.5
	tests := []struct {
		name   string
		report gsc.SearchAnalyticsReport
		want   string
	}{
		{"complete", gsc.SearchAnalyticsReport{Metadata: gsc.ReportMetadata{RowLimit: 3}}, ""},
		{"truncated without totals", gsc.SearchAnalyticsReport{Metadata: gsc.ReportMetadata{RowLimit: 3, Truncated: true}},
			"Truncated at --limit 3: totals above sum only these rows. Raise --limit for more."},
		{"truncated with totals", gsc.SearchAnalyticsReport{
			Metadata:   gsc.ReportMetadata{RowLimit: 3, Truncated: true},
			SiteTotals: &gsc.SiteTotals{Clicks: 120, Impressions: 9000, CTR: 0.0133, Position: &pos, BeforeRowFilter: true},
		}, "Truncated at --limit 3: totals above sum only these rows. Site totals (before row filters): 120 clicks, 9000 impressions, 1.33% CTR, position 7.5."},
		{"generativeAi totals", gsc.SearchAnalyticsReport{
			Metadata:   gsc.ReportMetadata{RowLimit: 3, Truncated: true, PositionOmitted: true},
			SiteTotals: &gsc.SiteTotals{Clicks: 120, Impressions: 9000, CTR: 0.0133, BeforeRowFilter: true},
		}, "Truncated at --limit 3: totals above sum only these rows. Site totals (before row filters): 120 clicks, 9000 impressions, 1.33% CTR."},
	}
	for _, tt := range tests {
		t.Run(tt.name, func(t *testing.T) {
			if got := truncationNote(&tt.report); got != tt.want {
				t.Errorf("truncationNote() =\n  %q\nwant\n  %q", got, tt.want)
			}
		})
	}
}
