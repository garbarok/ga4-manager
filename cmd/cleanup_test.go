package cmd

import (
	"bytes"
	"encoding/json"
	"errors"
	"fmt"
	"strings"
	"testing"

	"github.com/garbarok/ga4-manager/internal/config"
	"github.com/garbarok/ga4-manager/internal/ga4"
	"github.com/stretchr/testify/require"
)

type fakeCleanupClient struct {
	calls []string
	errs  map[string]error
}

func (c *fakeCleanupClient) remove(kind, property, name string) error {
	call := strings.Join([]string{kind, property, name}, "/")
	c.calls = append(c.calls, call)
	return c.errs[call]
}

func (c *fakeCleanupClient) DeleteConversion(property, name string) error {
	return c.remove("conversions", property, name)
}

func (c *fakeCleanupClient) DeleteDimension(property, name string) error {
	return c.remove("dimensions", property, name)
}

func (c *fakeCleanupClient) DeleteMetric(property, name string) error {
	return c.remove("metrics", property, name)
}

func TestCleanupBatchReportsPartialFailureAndContinues(t *testing.T) {
	projects := []*config.ProjectConfig{
		{
			Project: config.ProjectInfo{Name: "First"},
			GA4:     config.GA4Config{PropertyID: "123"},
			Cleanup: config.CleanupConfig{
				ConversionsToRemove: []string{"applied", "absent"},
				DimensionsToRemove:  []string{"denied"},
			},
		},
		{
			Project: config.ProjectInfo{Name: "Second"},
			GA4:     config.GA4Config{PropertyID: "456"},
			Cleanup: config.CleanupConfig{MetricsToRemove: []string{"later"}},
		},
	}
	client := &fakeCleanupClient{errs: map[string]error{
		"conversions/123/absent": fmt.Errorf("lookup: %w", ga4.ErrResourceAbsent),
		"dimensions/123/denied":  errors.New("property not found or permission denied"),
	}}
	var out bytes.Buffer
	err := runCleanupBatch(strings.NewReader(""), &out, projects, client, cleanupOptions{kind: "all", yes: true, json: true})
	require.ErrorContains(t, err, "cleanup failed for 1 item")
	require.Equal(t, []string{"conversions/123/applied", "conversions/123/absent", "dimensions/123/denied", "metrics/456/later"}, client.calls)

	var result cleanupResult
	require.NoError(t, json.Unmarshal(out.Bytes(), &result))
	require.False(t, result.Success)
	require.Equal(t, []cleanupProjectResult{
		{Name: "First", PropertyID: "123", Items: []cleanupItem{
			{Type: "conversions", Name: "applied", Status: cleanupDeleted},
			{Type: "conversions", Name: "absent", Status: cleanupAbsent},
			{Type: "dimensions", Name: "denied", Status: cleanupFailed, Error: "property not found or permission denied"},
		}},
		{Name: "Second", PropertyID: "456", Items: []cleanupItem{
			{Type: "metrics", Name: "later", Status: cleanupArchived},
		}},
	}, result.Projects)

	out.Reset()
	err = runCleanupBatch(strings.NewReader(""), &out, projects, client, cleanupOptions{kind: "all", yes: true})
	require.ErrorContains(t, err, "cleanup failed for 1 item")
	require.Contains(t, out.String(), "✗ denied: property not found or permission denied")
	require.NotContains(t, out.String(), "Cleanup complete!")
}

func TestCleanupBatchDryRunOnlyPlansSelectedType(t *testing.T) {
	projects := []*config.ProjectConfig{{
		Project: config.ProjectInfo{Name: "Preview"},
		GA4:     config.GA4Config{PropertyID: "123"},
		Cleanup: config.CleanupConfig{
			ConversionsToRemove: []string{"skip_conversion"},
			MetricsToRemove:     []string{"preview_metric"},
		},
	}}
	client := &fakeCleanupClient{}
	var out bytes.Buffer
	err := runCleanupBatch(strings.NewReader(""), &out, projects, client, cleanupOptions{kind: "metrics", dryRun: true, json: true})
	require.NoError(t, err)
	require.Empty(t, client.calls)

	var result cleanupResult
	require.NoError(t, json.Unmarshal(out.Bytes(), &result))
	require.True(t, result.Success)
	require.True(t, result.DryRun)
	require.Len(t, result.Projects, 1)
	require.Equal(t, []cleanupItem{{Type: "metrics", Name: "preview_metric", Status: cleanupWillArchive}}, result.Projects[0].Items)
}
