package config

import (
	"os"
	"path/filepath"
	"slices"
	"strings"
	"testing"

	"github.com/garbarok/ga4-manager/internal/validation"
)

// GA4 rejects these parameter names for custom dimensions and metrics.
func TestReservedParameterSet(t *testing.T) {
	want := []string{"engagement_time_msec", "firebase_screen", "firebase_screen_class", "ga_session_id", "ga_session_number", "session_id", "user_id"}
	got := slices.Sorted(slices.Values(validation.ReservedParameterNames))
	if !slices.Equal(got, want) {
		t.Fatalf("ReservedParameterNames = %v, want %v", got, want)
	}
}

func TestLoadConfigRejectsReservedParameters(t *testing.T) {
	for _, name := range validation.ReservedParameterNames {
		for _, kind := range []string{"dimensions", "metrics"} {
			yaml := "project:\n  name: t\nga4:\n  property_id: \"123456789\"\n" + kind + ":\n  - parameter: " + name +
				"\n    display_name: X\n    scope: EVENT\n    unit: STANDARD\n"
			path := filepath.Join(t.TempDir(), "c.yaml")
			if err := os.WriteFile(path, []byte(yaml), 0o600); err != nil {
				t.Fatal(err)
			}
			if _, err := LoadConfig(path); err == nil || !strings.Contains(err.Error(), "reserved") {
				t.Errorf("%s %q: err = %v, want reserved-name error", kind, name, err)
			}
		}
	}
}
