package gsc

import (
	"testing"
	"time"
)

// URL Inspection allows 2,000 requests per property per day; warn at 75%, stop-level at 95%.
func TestQuotaTrackerLimits(t *testing.T) {
	q := newQuotaTracker(time.Now())
	if q.dailyLimit != 2000 || q.warningThreshold != 1500 || q.criticalThreshold != 1900 {
		t.Fatalf("quota = %d/%d/%d, want 2000/1500/1900", q.dailyLimit, q.warningThreshold, q.criticalThreshold)
	}
}
