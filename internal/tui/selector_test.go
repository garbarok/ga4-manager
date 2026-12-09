package tui

import (
	"os"
	"path/filepath"
	"testing"
)

func TestParseProjectFileReadsAnalyticsBlock(t *testing.T) {
	for name, body := range map[string]string{
		"analytics": "project: {name: A}\nanalytics: {property_id: \"42\"}\n",
		"legacy":    "project: {name: A}\nga4: {property_id: \"42\"}\n",
	} {
		path := filepath.Join(t.TempDir(), name+".yaml")
		if err := os.WriteFile(path, []byte(body), 0o600); err != nil {
			t.Fatal(err)
		}
		item, err := parseProjectFile(path)
		if err != nil {
			t.Fatal(err)
		}
		if item.PropertyID != "42" {
			t.Errorf("%s: PropertyID = %q, want 42", name, item.PropertyID)
		}
	}
}
