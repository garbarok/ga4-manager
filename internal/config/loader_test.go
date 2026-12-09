package config

import (
	"os"
	"path/filepath"
	"strings"
	"testing"

	"github.com/garbarok/ga4-manager/internal/validation"
)

func TestParseConfig(t *testing.T) {
	tests := []struct {
		name    string
		yaml    string
		wantErr string // substring; "" means success
	}{
		{
			name: "analytics block with dimensions",
			yaml: `
project: {name: X}
analytics: {property_id: "123456789"}
dimensions:
  - {parameter: user_tier, display_name: User Tier, scope: USER}
`,
		},
		{
			name: "legacy ga4 block with dimensions",
			yaml: `
project: {name: X}
ga4: {property_id: "123456789"}
dimensions:
  - {parameter: user_tier, display_name: User Tier, scope: USER}
`,
		},
		{
			name: "dimensions without any property id",
			yaml: `
project: {name: X}
dimensions:
  - {parameter: user_tier, display_name: User Tier, scope: USER}
`,
			wantErr: "property_id",
		},
		{
			name: "metrics without any property id",
			yaml: `
project: {name: X}
metrics:
  - {parameter: score, display_name: Score, unit: STANDARD, scope: EVENT}
`,
			wantErr: "property_id",
		},
		{
			name: "conversions without any property id",
			yaml: `
project: {name: X}
conversions:
  - {name: signup, counting_method: ONCE_PER_EVENT}
`,
			wantErr: "property_id",
		},
		{
			name: "hreflang URL without a host",
			yaml: `
project: {name: X}
search_console:
  site_url: "sc-domain:example.com"
  hreflang_pairs:
    - {en: "https://example.com/a", es: "https:///b"}
`,
			wantErr: "absolute http(s) URL",
		},
		{
			name: "hreflang pair on the site's subdomain",
			yaml: `
project: {name: X}
search_console:
  site_url: "sc-domain:example.com"
  hreflang_pairs:
    - {en: "https://www.example.com/a", es: "https://example.com/b"}
`,
		},
		{
			name: "reserved dimension parameter",
			yaml: `
project: {name: X}
ga4: {property_id: "1"}
dimensions:
  - {parameter: session_id, display_name: Session, scope: EVENT}
`,
			wantErr: "reserved",
		},
		{
			name: "reserved metric parameter",
			yaml: `
project: {name: X}
ga4: {property_id: "1"}
metrics:
  - {parameter: engagement_time_msec, display_name: Engagement, unit: STANDARD, scope: EVENT}
`,
			wantErr: "reserved",
		},
		{
			name: "reserved prefix on conversion",
			yaml: `
project: {name: X}
ga4: {property_id: "1"}
conversions:
  - {name: google_signup, counting_method: ONCE_PER_EVENT}
`,
			wantErr: "reserved prefix",
		},
	}
	for _, tt := range tests {
		t.Run(tt.name, func(t *testing.T) {
			_, err := ParseConfig([]byte(tt.yaml))
			if tt.wantErr == "" {
				if err != nil {
					t.Fatalf("unexpected error: %v", err)
				}
				return
			}
			if err == nil || !strings.Contains(err.Error(), tt.wantErr) {
				t.Fatalf("error = %v, want it to contain %q", err, tt.wantErr)
			}
		})
	}
}

// Every shipped example config must load: they are what new users copy.
func TestExampleConfigsLoad(t *testing.T) {
	paths, err := filepath.Glob("../../configs/examples/*.yaml")
	if err != nil || len(paths) == 0 {
		t.Fatalf("no example configs found: %v", err)
	}
	paths = append(paths, "../../testdata/valid_project.yaml", "../../testdata/minimal_project.yaml")
	for _, p := range paths {
		if _, err := LoadConfig(p); err != nil {
			t.Errorf("%s: %v", p, err)
		}
	}
}

// FuzzParseConfig checks that ParseConfig never panics and that a config it
// accepts satisfies the GA4 name rules (parse, don't validate: callers rely on it).
func FuzzParseConfig(f *testing.F) {
	for _, p := range []string{"../../testdata/valid_project.yaml", "../../testdata/minimal_project.yaml", "../../testdata/invalid_project_missing_property.yaml"} {
		if data, err := os.ReadFile(p); err == nil {
			f.Add(data)
		}
	}
	f.Add([]byte("project: {name: X}\nanalytics: {property_id: \"1\"}\ndimensions:\n  - {parameter: a, display_name: A, scope: USER}\n"))

	f.Fuzz(func(t *testing.T, data []byte) {
		cfg, err := ParseConfig(data)
		if err != nil {
			return
		}
		if cfg.Project.Name == "" {
			t.Fatal("accepted config without project.name")
		}
		for _, c := range cfg.Conversions {
			if err := validation.ValidateEventName(c.Name); err != nil {
				t.Fatalf("accepted invalid conversion name %q: %v", c.Name, err)
			}
		}
		for _, d := range cfg.Dimensions {
			if err := validation.ValidateParameterName(d.ParameterName); err != nil {
				t.Fatalf("accepted invalid dimension parameter %q: %v", d.ParameterName, err)
			}
		}
		for _, m := range cfg.Metrics {
			if err := validation.ValidateParameterName(m.ParameterName); err != nil {
				t.Fatalf("accepted invalid metric parameter %q: %v", m.ParameterName, err)
			}
		}
		if len(cfg.Conversions)+len(cfg.Dimensions)+len(cfg.Metrics) > 0 && cfg.GetPropertyID() == "" {
			t.Fatal("accepted GA4 resources without a property ID")
		}
	})
}

func TestAccessorsPreferAnalyticsBlock(t *testing.T) {
	cfg, err := ParseConfig([]byte(`
project: {name: X}
analytics: {property_id: "42", tier: "360"}
ga4: {property_id: "7"}
`))
	if err != nil {
		t.Fatal(err)
	}
	if got := cfg.GetPropertyID(); got != "42" {
		t.Errorf("GetPropertyID() = %q, want 42", got)
	}
	if got := cfg.GetTier(); got != "360" {
		t.Errorf("GetTier() = %q, want 360", got)
	}
	if got := (&ProjectConfig{}).GetTier(); got != "standard" {
		t.Errorf("empty GetTier() = %q, want standard", got)
	}
}

func TestCoversHost(t *testing.T) {
	domain := &SearchConsoleConfig{SiteURL: "sc-domain:Example.com"}
	prefix := &SearchConsoleConfig{SiteURL: "https://www.example.com/"}
	broken := &SearchConsoleConfig{SiteURL: "https://exa mple.com/"}
	tests := []struct {
		sc   *SearchConsoleConfig
		host string
		want bool
	}{
		{domain, "example.com", true},
		{domain, "WWW.example.com", true},
		{domain, "badexample.com", false},
		{domain, "", false},
		{prefix, "www.example.com", true},
		{prefix, "example.com", false},
		{broken, "exa mple.com", false},
	}
	for _, tt := range tests {
		if got := tt.sc.CoversHost(tt.host); got != tt.want {
			t.Errorf("%s CoversHost(%q) = %v, want %v", tt.sc.SiteURL, tt.host, got, tt.want)
		}
	}
}
