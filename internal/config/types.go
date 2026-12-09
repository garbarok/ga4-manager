package config

import (
	"net/url"
	"strings"
)

// ProjectConfig represents a project configuration loaded from YAML
// Supports GA4-only, GSC-only, or combined configurations
type ProjectConfig struct {
	// Basic project information
	Project ProjectInfo `yaml:"project"`

	// Google Analytics 4 configuration (optional - for GA4-only or combined configs)
	Analytics *AnalyticsConfig `yaml:"analytics,omitempty"`

	// Google Search Console configuration (optional - for GSC-only or combined configs)
	SearchConsole *SearchConsoleConfig `yaml:"search_console,omitempty"`

	// Legacy GA4 configuration (deprecated, use Analytics instead)
	// Kept for backward compatibility with existing configs
	GA4 GA4Config `yaml:"ga4,omitempty"`

	// Conversion events to track (GA4)
	Conversions []ConversionConfig `yaml:"conversions,omitempty"`

	// Custom dimensions (GA4)
	Dimensions []DimensionConfig `yaml:"dimensions,omitempty"`

	// Custom metrics (GA4)
	Metrics []MetricConfig `yaml:"metrics,omitempty"`

	// Calculated metrics (GA4)
	CalculatedMetrics []CalculatedMetricConfig `yaml:"calculated_metrics,omitempty"`

	// Audiences (GA4 - manual setup - API cannot create these)
	Audiences []AudienceConfig `yaml:"audiences,omitempty"`

	// Cleanup configuration (GA4)
	Cleanup CleanupConfig `yaml:"cleanup,omitempty"`

	// Data retention settings (GA4)
	DataRetention *DataRetentionConfig `yaml:"data_retention,omitempty"`

	// Enhanced measurement settings (GA4)
	EnhancedMeasurement *EnhancedMeasurementConfig `yaml:"enhanced_measurement,omitempty"`
}

// HasAnalytics returns true if this config includes GA4 analytics setup
func (pc *ProjectConfig) HasAnalytics() bool {
	return pc.Analytics != nil || pc.GetPropertyID() != ""
}

// HasSearchConsole returns true if this config includes GSC setup
func (pc *ProjectConfig) HasSearchConsole() bool {
	return pc.SearchConsole != nil
}

// analyticsBlock returns the effective GA4 settings: the `analytics` block
// when present, otherwise the legacy `ga4` block. Read GA4 settings only
// through the Get* accessors below; a lint rule (forbidigo in .golangci.yml)
// rejects direct reads of the legacy block elsewhere.
func (pc *ProjectConfig) analyticsBlock() AnalyticsConfig {
	if pc.Analytics != nil {
		return *pc.Analytics
	}
	return pc.GA4
}

// GetPropertyID returns the GA4 property ID from either Analytics or legacy GA4 config
func (pc *ProjectConfig) GetPropertyID() string {
	return pc.analyticsBlock().PropertyID
}

// GetTier returns the GA4 tier ("standard" or "360"), "standard" when unset.
func (pc *ProjectConfig) GetTier() string {
	if t := pc.analyticsBlock().Tier; t != "" {
		return t
	}
	return "standard"
}

// ProjectInfo contains basic project metadata
type ProjectInfo struct {
	Name        string `yaml:"name"`
	Description string `yaml:"description,omitempty"`
	Version     string `yaml:"version,omitempty"`
	URL         string `yaml:"url,omitempty"` // Project URL for reference
}

// AnalyticsConfig contains Google Analytics 4 configuration
type AnalyticsConfig struct {
	PropertyID    string `yaml:"property_id"`
	MeasurementID string `yaml:"measurement_id,omitempty"`
	DataStreamID  string `yaml:"data_stream_id,omitempty"`
	Tier          string `yaml:"tier,omitempty"` // "standard" (free) or "360" (paid)
}

// GA4Config contains GA4-specific identifiers (legacy, use AnalyticsConfig).
// It is an alias for AnalyticsConfig: the two structs were field-for-field
// identical, so they share one definition. The distinct YAML keys (`ga4` vs
// `analytics`) come from the field tags on ProjectConfig, not from the type.
type GA4Config = AnalyticsConfig

// SearchConsoleConfig contains Google Search Console configuration
type SearchConsoleConfig struct {
	// Site URL (must match verified property in GSC)
	SiteURL string `yaml:"site_url"`

	// Sitemaps to manage
	Sitemaps []SitemapConfig `yaml:"sitemaps,omitempty"`

	// URL inspection configuration
	URLInspection *URLInspectionConfig `yaml:"url_inspection,omitempty"`

	// Search analytics configuration
	SearchAnalytics *SearchAnalyticsConfig `yaml:"search_analytics,omitempty"`

	// HreflangPairs declares translated page sets checked by `gsc hreflang`.
	// Each entry maps a language code (e.g. "en", "es") to an absolute URL on
	// the site. When absent, the hreflang diagnostic discovers pairs itself.
	HreflangPairs []map[string]string `yaml:"hreflang_pairs,omitempty"`
}

// SiteHost returns the host a GSC site identifier covers: the bare domain for
// sc-domain: properties, or the prefix URL's host for URL-prefix properties.
func (sc *SearchConsoleConfig) SiteHost() string {
	if strings.HasPrefix(sc.SiteURL, "sc-domain:") {
		return strings.ToLower(strings.TrimPrefix(sc.SiteURL, "sc-domain:"))
	}
	u, err := url.Parse(sc.SiteURL)
	if err != nil {
		return ""
	}
	return strings.ToLower(u.Hostname())
}

// CoversHost reports whether host belongs to the GSC site. A domain property
// covers the domain and every subdomain (www., m., …); a URL-prefix property
// covers only its exact host.
func (sc *SearchConsoleConfig) CoversHost(host string) bool {
	site := sc.SiteHost()
	host = strings.ToLower(host)
	if site == "" || host == "" {
		return false
	}
	if strings.HasPrefix(sc.SiteURL, "sc-domain:") {
		return host == site || strings.HasSuffix(host, "."+site)
	}
	return host == site
}

// SitemapConfig defines a sitemap to submit to GSC
type SitemapConfig struct {
	URL         string `yaml:"url"`
	AutoSubmit  bool   `yaml:"auto_submit,omitempty"`
	Description string `yaml:"description,omitempty"`
}

// URLInspectionConfig defines URLs to monitor for indexing issues
type URLInspectionConfig struct {
	// Priority URLs to check regularly
	PriorityURLs []string `yaml:"priority_urls,omitempty"`

	// URL patterns to monitor (e.g., "/blog/*")
	Patterns []URLPatternConfig `yaml:"patterns,omitempty"`

	// Issues to alert on
	Alerts []string `yaml:"alerts,omitempty"`
}

// URLPatternConfig defines a URL pattern to monitor
type URLPatternConfig struct {
	Pattern     string `yaml:"pattern"`
	Description string `yaml:"description,omitempty"`
}

// SearchAnalyticsConfig defines search analytics reporting settings
type SearchAnalyticsConfig struct {
	// Date range for reports
	DateRange *DateRangeConfig `yaml:"date_range,omitempty"`

	// Dimensions to include in reports
	Dimensions []string `yaml:"dimensions,omitempty"`

	// Metrics to track
	Metrics []string `yaml:"metrics,omitempty"`

	// Filters for focused reporting
	Filters []SearchFilterConfig `yaml:"filters,omitempty"`

	// Alert thresholds
	Alerts []SearchAlertConfig `yaml:"alerts,omitempty"`
}

// DateRangeConfig defines a date range for reports
type DateRangeConfig struct {
	Days int `yaml:"days"` // Last N days
}

// SearchFilterConfig defines a filter for search analytics
type SearchFilterConfig struct {
	Dimension   string   `yaml:"dimension"`
	Operator    string   `yaml:"operator"`
	Expression  string   `yaml:"expression,omitempty"`
	Expressions []string `yaml:"expressions,omitempty"` // For "in" operator
}

// SearchAlertConfig defines an alert threshold for search metrics
type SearchAlertConfig struct {
	Metric    string  `yaml:"metric"`
	Condition string  `yaml:"condition"`
	Value     float64 `yaml:"value"`
	Message   string  `yaml:"message"`
}

// ConversionConfig defines a conversion event
type ConversionConfig struct {
	Name           string `yaml:"name"`
	CountingMethod string `yaml:"counting_method"` // ONCE_PER_SESSION or ONCE_PER_EVENT
	Description    string `yaml:"description,omitempty"`
	Priority       string `yaml:"priority,omitempty"` // high, medium, low (for tier limits)
}

// DimensionConfig defines a custom dimension
type DimensionConfig struct {
	ParameterName string `yaml:"parameter"`
	DisplayName   string `yaml:"display_name"`
	Description   string `yaml:"description,omitempty"`
	Scope         string `yaml:"scope"`              // USER or EVENT
	Priority      string `yaml:"priority,omitempty"` // high, medium, low (for tier limits)
}

// MetricConfig defines a custom metric
type MetricConfig struct {
	ParameterName   string `yaml:"parameter"`
	DisplayName     string `yaml:"display_name"`
	Description     string `yaml:"description,omitempty"`
	MeasurementUnit string `yaml:"unit"`               // STANDARD, CURRENCY, DISTANCE, etc.
	Scope           string `yaml:"scope"`              // EVENT
	Priority        string `yaml:"priority,omitempty"` // high, medium, low (for tier limits)
	// RestrictedMetricType is required for CURRENCY metrics: COST_DATA or REVENUE_DATA.
	// Defaults to REVENUE_DATA when MeasurementUnit==CURRENCY and this is empty.
	// Must be empty for non-CURRENCY metrics.
	RestrictedMetricType string `yaml:"restricted_metric_type,omitempty"`
}

// CalculatedMetricConfig defines a calculated metric
type CalculatedMetricConfig struct {
	Name        string `yaml:"name"`
	Formula     string `yaml:"formula"`
	Description string `yaml:"description,omitempty"`
	MetricUnit  string `yaml:"metric_unit,omitempty"`
}

// AudienceConfig defines an audience (manual setup only)
type AudienceConfig struct {
	Name        string   `yaml:"name"`
	Description string   `yaml:"description"`
	Duration    int      `yaml:"duration"`
	Conditions  []string `yaml:"conditions,omitempty"`
}

// CleanupConfig defines items to remove from GA4
type CleanupConfig struct {
	ConversionsToRemove []string `yaml:"conversions_to_remove,omitempty"`
	DimensionsToRemove  []string `yaml:"dimensions_to_remove,omitempty"`
	MetricsToRemove     []string `yaml:"metrics_to_remove,omitempty"`
	Reason              string   `yaml:"reason,omitempty"`
}

// DataRetentionConfig configures data retention
type DataRetentionConfig struct {
	EventDataRetention         string `yaml:"event_data_retention"` // TWO_MONTHS, FOURTEEN_MONTHS, etc.
	ResetUserDataOnNewActivity bool   `yaml:"reset_user_data_on_new_activity"`
}

// EnhancedMeasurementConfig configures automatic event tracking
type EnhancedMeasurementConfig struct {
	PageViews        bool `yaml:"page_views"`
	Scrolls          bool `yaml:"scrolls"`
	OutboundClicks   bool `yaml:"outbound_clicks"`
	SiteSearch       bool `yaml:"site_search"`
	VideoEngagement  bool `yaml:"video_engagement"`
	FileDownloads    bool `yaml:"file_downloads"`
	PageChanges      bool `yaml:"page_changes"` // For SPAs
	FormInteractions bool `yaml:"form_interactions"`
}
