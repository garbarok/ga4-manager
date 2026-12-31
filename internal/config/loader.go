package config

import (
	"fmt"
	"net/url"
	"os"
	"path/filepath"
	"strings"

	"github.com/garbarok/ga4-manager/internal/validation"
	"gopkg.in/yaml.v3"
)

// LoadConfig loads a project configuration from a YAML file
func LoadConfig(path string) (*ProjectConfig, error) {
	// Read file
	data, err := os.ReadFile(path)
	if err != nil {
		return nil, fmt.Errorf("failed to read config file: %w", err)
	}
	return ParseConfig(data)
}

// ParseConfig parses and validates a project configuration from YAML. A
// config it returns satisfies every name rule in internal/validation, so code
// downstream of it does not need to re-check them.
func ParseConfig(data []byte) (*ProjectConfig, error) {
	var config ProjectConfig
	if err := yaml.Unmarshal(data, &config); err != nil {
		return nil, fmt.Errorf("failed to parse YAML: %w", err)
	}

	// Validate config
	if err := validateConfig(&config); err != nil {
		return nil, fmt.Errorf("invalid config: %w", err)
	}

	return &config, nil
}

// LoadConfigByName loads the config named name ("my-project" → my-project.yaml),
// resolved by ResolveConfigPath.
func LoadConfigByName(name string) (*ProjectConfig, error) {
	path, err := ResolveConfigPath(name)
	if err != nil {
		return nil, err
	}
	return LoadConfig(path)
}

// ResolveConfigPath returns the file a config name refers to. Every --project
// flag goes through here, so name resolution has one implementation.
// Operator directories (OperatorConfigDirs) are searched before the example
// templates, so a real config is never shadowed by an example of the same
// name. The error lists every directory searched.
func ResolveConfigPath(name string) (string, error) {
	// A path to a YAML file works too, so callers that only take a name
	// (ga4 link --project) can still point at any config.
	if strings.HasSuffix(name, ".yaml") || strings.HasSuffix(name, ".yml") || strings.ContainsRune(name, filepath.Separator) {
		if _, err := os.Stat(name); err == nil {
			return name, nil
		}
	}
	searched := append(OperatorConfigDirs(), ExampleConfigDirs()...)
	for _, dir := range searched {
		path := filepath.Join(dir, name+".yaml")
		if _, err := os.Stat(path); err == nil {
			return path, nil
		}
	}
	return "", fmt.Errorf("config not found: %s (searched %s; set %s or pass a config path)", name, strings.Join(searched, ", "), ConfigDirEnv)
}

// ListAvailableConfigs returns the names of the configs in every searched
// directory (operator directories first, then examples), without duplicates.
func ListAvailableConfigs() ([]string, error) {
	var configs []string
	seen := map[string]bool{}
	for _, dir := range append(OperatorConfigDirs(), ExampleConfigDirs()...) {
		entries, err := os.ReadDir(dir)
		if err != nil {
			continue
		}
		for _, entry := range entries {
			if entry.IsDir() || !strings.HasSuffix(entry.Name(), ".yaml") {
				continue
			}
			name := strings.TrimSuffix(entry.Name(), ".yaml")
			if !seen[name] {
				seen[name] = true
				configs = append(configs, name)
			}
		}
	}
	return configs, nil
}

// validateConfig validates a ProjectConfig
func validateConfig(config *ProjectConfig) error {
	// Validate project info
	if config.Project.Name == "" {
		return fmt.Errorf("project.name is required")
	}

	// Validate GA4 config (only if GA4 features are configured)
	hasGA4Config := len(config.Conversions) > 0 ||
		len(config.Dimensions) > 0 || len(config.Metrics) > 0

	if hasGA4Config && config.GetPropertyID() == "" {
		return fmt.Errorf("analytics.property_id (or legacy ga4.property_id) is required when using GA4 features")
	}

	// Validate conversions
	for i, conv := range config.Conversions {
		if conv.Name == "" {
			return fmt.Errorf("conversions[%d].name is required", i)
		}
		if err := validation.ValidateEventName(conv.Name); err != nil {
			return fmt.Errorf("conversions[%d].name: %w", i, err)
		}
		if conv.CountingMethod != "ONCE_PER_SESSION" && conv.CountingMethod != "ONCE_PER_EVENT" {
			return fmt.Errorf("conversions[%d].counting_method must be ONCE_PER_SESSION or ONCE_PER_EVENT", i)
		}
	}

	// Validate dimensions
	for i, dim := range config.Dimensions {
		if dim.ParameterName == "" {
			return fmt.Errorf("dimensions[%d].parameter is required", i)
		}
		if dim.DisplayName == "" {
			return fmt.Errorf("dimensions[%d].display_name is required", i)
		}
		if dim.Scope != "USER" && dim.Scope != "EVENT" {
			return fmt.Errorf("dimensions[%d].scope must be USER or EVENT", i)
		}
		if err := validation.ValidateParameterName(dim.ParameterName); err != nil {
			return fmt.Errorf("dimensions[%d].parameter: %w", i, err)
		}
	}

	// Validate metrics
	for i, metric := range config.Metrics {
		if metric.ParameterName == "" {
			return fmt.Errorf("metrics[%d].parameter is required", i)
		}
		if metric.DisplayName == "" {
			return fmt.Errorf("metrics[%d].display_name is required", i)
		}
		if metric.Scope != "EVENT" {
			return fmt.Errorf("metrics[%d].scope must be EVENT", i)
		}
		if err := validation.ValidateParameterName(metric.ParameterName); err != nil {
			return fmt.Errorf("metrics[%d].parameter: %w", i, err)
		}
		// Note: Unit validation is flexible - GA4 supports various units
	}

	// Validate calculated metrics
	for i, calc := range config.CalculatedMetrics {
		if calc.Name == "" {
			return fmt.Errorf("calculated_metrics[%d].name is required", i)
		}
		if calc.Formula == "" {
			return fmt.Errorf("calculated_metrics[%d].formula is required", i)
		}
	}

	// Validate data retention
	if config.DataRetention != nil {
		validRetentions := map[string]bool{
			"TWO_MONTHS":          true,
			"FOURTEEN_MONTHS":     true,
			"TWENTY_SIX_MONTHS":   true,
			"THIRTY_EIGHT_MONTHS": true,
			"FIFTY_MONTHS":        true,
		}
		if !validRetentions[config.DataRetention.EventDataRetention] {
			return fmt.Errorf("data_retention.event_data_retention must be one of: TWO_MONTHS, FOURTEEN_MONTHS, TWENTY_SIX_MONTHS, THIRTY_EIGHT_MONTHS, FIFTY_MONTHS")
		}
	}

	// Validate SearchConsole configuration
	if config.SearchConsole != nil {
		if err := validateSearchConsoleConfig(config.SearchConsole); err != nil {
			return fmt.Errorf("search_console validation failed: %w", err)
		}
	}

	return nil
}

// validateSearchConsoleConfig validates Search Console configuration
func validateSearchConsoleConfig(sc *SearchConsoleConfig) error {
	// Validate site URL
	if sc.SiteURL == "" {
		return fmt.Errorf("site_url is required")
	}

	// Validate site URL format (supports both sc-domain: and https://)
	if strings.HasPrefix(sc.SiteURL, "sc-domain:") {
		domain := strings.TrimPrefix(sc.SiteURL, "sc-domain:")
		if domain == "" {
			return fmt.Errorf("domain property must include domain after 'sc-domain:': %s", sc.SiteURL)
		}
	} else if strings.HasPrefix(sc.SiteURL, "sc-creator-profile:") {
		// Platform property (YouTube, Instagram, TikTok or X profile).
		if strings.TrimPrefix(sc.SiteURL, "sc-creator-profile:") == "" {
			return fmt.Errorf("platform property must include a profile after 'sc-creator-profile:': %s", sc.SiteURL)
		}
	} else {
		// URL prefix property must end with /
		if !strings.HasSuffix(sc.SiteURL, "/") {
			return fmt.Errorf("URL prefix property must end with '/': %s", sc.SiteURL)
		}
		// Must be valid URL with http/https
		if !strings.HasPrefix(sc.SiteURL, "http://") && !strings.HasPrefix(sc.SiteURL, "https://") {
			return fmt.Errorf("URL prefix property must use http or https scheme: %s", sc.SiteURL)
		}
	}

	// Validate URL inspection config
	if sc.URLInspection != nil {
		for i, url := range sc.URLInspection.PriorityURLs {
			if url == "" {
				return fmt.Errorf("url_inspection.priority_urls[%d] cannot be empty", i)
			}
			// Validate URL format
			if !strings.HasPrefix(url, "http://") && !strings.HasPrefix(url, "https://") {
				return fmt.Errorf("url_inspection.priority_urls[%d] must use http or https scheme: %s", i, url)
			}
		}

		// Validate patterns (if any)
		for i, pattern := range sc.URLInspection.Patterns {
			if pattern.Pattern == "" {
				return fmt.Errorf("url_inspection.patterns[%d].pattern is required", i)
			}
		}
	}

	return validateHreflangPairs(sc)
}

// validateHreflangPairs requires every pair to name at least two languages,
// each pointing at an absolute http(s) URL on the configured site — the
// hreflang diagnostic only ever fetches own-site pages.
func validateHreflangPairs(sc *SearchConsoleConfig) error {
	for i, pair := range sc.HreflangPairs {
		if len(pair) < 2 {
			return fmt.Errorf("hreflang_pairs[%d] must list at least two languages", i)
		}
		for lang, raw := range pair {
			if lang == "" {
				return fmt.Errorf("hreflang_pairs[%d] has an empty language code", i)
			}
			u, err := url.Parse(raw)
			if err != nil || (u.Scheme != "http" && u.Scheme != "https") || u.Host == "" {
				return fmt.Errorf("hreflang_pairs[%d].%s must be an absolute http(s) URL: %q", i, lang, raw)
			}
			if !sc.CoversHost(u.Hostname()) {
				return fmt.Errorf("hreflang_pairs[%d].%s host %q is not covered by site_url %s", i, lang, u.Hostname(), sc.SiteURL)
			}
		}
	}
	return nil
}
