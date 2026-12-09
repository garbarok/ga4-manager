package gsc

import (
	"bytes"
	"encoding/json"
	"fmt"
	"io"
	"net/http"
	"net/url"
	"strings"

	"google.golang.org/api/option"
	"google.golang.org/api/searchconsole/v1"
	htransport "google.golang.org/api/transport/http"
)

// Search Analytics scopes. ScopeGenerativeAI restricts clicks, impressions and
// CTR to generative AI features (AI Overviews, AI Mode, generative AI in
// Discover). Announced 2026-12-09; the Go SDK does not expose the field yet,
// so generativeAi queries go through queryScopedPage.
const (
	ScopeOverall      = "overall"
	ScopeGenerativeAI = "generativeAi"
)

// GenerativeAIDataStart is the first date Search Console has generative AI
// data for. Earlier days return no rows.
const GenerativeAIDataStart = "2026-05-18"

// PlatformPropertyPrefix marks a platform property (YouTube, Instagram,
// TikTok or X profile), e.g. sc-creator-profile:tiktok.com/user/xyz.
const PlatformPropertyPrefix = "sc-creator-profile:"

// IsPlatformProperty reports whether siteURL is a platform property.
func IsPlatformProperty(siteURL string) bool {
	return strings.HasPrefix(siteURL, PlatformPropertyPrefix)
}

// ValidSearchTypes lists the Search Analytics `type` values.
var ValidSearchTypes = map[string]bool{
	"web":           true,
	"image":         true,
	"video":         true,
	"news":          true,
	"discover":      true,
	"googleNews":    true,
	"webMultimodal": true,
}

// generativeAISearchTypes are the only types the API accepts with
// scope=generativeAi.
var generativeAISearchTypes = map[string]bool{
	"web":           true,
	"webMultimodal": true,
	"discover":      true,
}

// ValidateScope checks the scope / search type pair and the dimensions the
// generative AI report supports (it has no query-level breakdown).
func ValidateScope(scope, searchType string, dimensions []string) error {
	if searchType != "" && !ValidSearchTypes[searchType] {
		return fmt.Errorf("invalid search type '%s': must be one of web, image, video, news, discover, googleNews, webMultimodal", searchType)
	}
	switch scope {
	case "", ScopeOverall:
		return nil
	case ScopeGenerativeAI:
	default:
		return fmt.Errorf("invalid scope '%s': must be %s or %s", scope, ScopeOverall, ScopeGenerativeAI)
	}
	if searchType != "" && !generativeAISearchTypes[searchType] {
		return fmt.Errorf("scope %s supports only search types web, webMultimodal and discover, got '%s'", ScopeGenerativeAI, searchType)
	}
	for _, d := range dimensions {
		if d == "query" {
			return fmt.Errorf("scope %s has no query-level data: drop the 'query' dimension", ScopeGenerativeAI)
		}
	}
	return nil
}

// queryScopedPage runs one Search Analytics page with a non-default scope.
// It sends the SDK request as JSON plus the `scope` field the SDK lacks, using
// the same ADC credentials as the SDK service.
func (c *Client) queryScopedPage(siteURL, scope string, req *searchconsole.SearchAnalyticsQueryRequest) (*searchconsole.SearchAnalyticsQueryResponse, error) {
	if c.httpClient == nil {
		hc, _, err := htransport.NewClient(c.ctx, option.WithScopes(searchconsole.WebmastersReadonlyScope))
		if err != nil {
			return nil, fmt.Errorf("failed to create HTTP client: %w", err)
		}
		c.httpClient = hc
	}

	// The SDK struct marshals through its own MarshalJSON; decode it into a
	// map so the extra field can be added without losing ForceSendFields.
	raw, err := json.Marshal(req)
	if err != nil {
		return nil, err
	}
	body := map[string]any{}
	if err := json.Unmarshal(raw, &body); err != nil {
		return nil, err
	}
	body["scope"] = scope
	payload, err := json.Marshal(body)
	if err != nil {
		return nil, err
	}

	base := c.basePath
	if base == "" {
		base = c.service.BasePath
	}
	endpoint := strings.TrimSuffix(base, "/") + "/webmasters/v3/sites/" + url.PathEscape(siteURL) + "/searchAnalytics/query"
	httpReq, err := http.NewRequestWithContext(c.ctx, http.MethodPost, endpoint, bytes.NewReader(payload))
	if err != nil {
		return nil, err
	}
	httpReq.Header.Set("Content-Type", "application/json")

	resp, err := c.httpClient.Do(httpReq)
	if err != nil {
		return nil, err
	}
	defer func() { _ = resp.Body.Close() }()
	data, err := io.ReadAll(resp.Body)
	if err != nil {
		return nil, err
	}
	if resp.StatusCode != http.StatusOK {
		return nil, fmt.Errorf("HTTP %d: %s", resp.StatusCode, strings.TrimSpace(string(data)))
	}
	out := &searchconsole.SearchAnalyticsQueryResponse{}
	if err := json.Unmarshal(data, out); err != nil {
		return nil, fmt.Errorf("decode response: %w", err)
	}
	return out, nil
}
