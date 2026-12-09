package cmd

import (
	"bufio"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"log/slog"
	"os"
	"strings"

	"github.com/fatih/color"
	"github.com/garbarok/ga4-manager/internal/config"
	"github.com/garbarok/ga4-manager/internal/ga4"
	"github.com/garbarok/ga4-manager/internal/render"
	"github.com/garbarok/ga4-manager/internal/tui"
	"github.com/spf13/cobra"
)

var (
	cleanupDryRun      bool
	cleanupType        string
	cleanupYes         bool
	cleanupProject     string
	cleanupAllProjects bool
	cleanupConfigPath  string
	cleanupFormat      string
)

var cleanupCmd = &cobra.Command{
	Use:   "cleanup",
	Short: "Remove unused events and dimensions from GA4",
	Long: `Remove conversion events, custom dimensions, and custom metrics that are not implemented in your tracking code.
This helps reduce noise, improve data quality, and free up GA4 property quota.
Dry-run only reads local configuration. It does not check credentials or property access.
Use --format json for per-project results. An apply run in JSON mode requires --yes.
If any operation fails, cleanup exits with status 1 after attempting the remaining operations.`,
	Example: `  # Preview cleanup (dry-run)
  ga4 cleanup --config configs/my-blog.yaml --dry-run

  # Preview as JSON without credentials
  ga4 cleanup --config configs/my-blog.yaml --dry-run --format json

  # Remove unused conversions only
  ga4 cleanup --config configs/my-blog.yaml --type conversions

  # Remove unused metrics only
  ga4 cleanup --config configs/my-blog.yaml --type metrics

  # Remove conversions, dimensions, and metrics (everything)
  ga4 cleanup --config configs/my-blog.yaml --type all

  # Skip confirmation prompt
  ga4 cleanup --config configs/my-blog.yaml --yes

  # Cleanup all available config files
  ga4 cleanup --all --dry-run`,
	RunE: runCleanup,
}

func init() {
	rootCmd.AddCommand(cleanupCmd)
	cleanupCmd.Flags().StringVarP(&cleanupProject, "project", "p", "", "Config file name (e.g., basic-ecommerce, content-site)")
	cleanupCmd.Flags().BoolVarP(&cleanupAllProjects, "all", "a", false, "Cleanup all projects")
	cleanupCmd.Flags().StringVarP(&cleanupConfigPath, "config", "c", "", "Path to configuration file")
	cleanupCmd.Flags().BoolVar(&cleanupDryRun, "dry-run", false, "Preview changes without applying them")
	cleanupCmd.Flags().StringVarP(&cleanupType, "type", "t", "all", "What to cleanup: conversions, dimensions, metrics, all")
	cleanupCmd.Flags().StringVar(&cleanupFormat, "format", "table", "Output format: table or json")
	cleanupCmd.Flags().BoolVarP(&cleanupYes, "yes", "y", false, "Skip confirmation prompt")
}

type cleanupOptions struct {
	kind   string
	dryRun bool
	yes    bool
	json   bool
}

type cleanupClient interface {
	DeleteConversion(propertyID, name string) error
	DeleteDimension(propertyID, name string) error
	DeleteMetric(propertyID, name string) error
}

type cleanupStatus string

const (
	cleanupWillDelete  cleanupStatus = "will_delete"
	cleanupWillArchive cleanupStatus = "will_archive"
	cleanupDeleted     cleanupStatus = "deleted"
	cleanupArchived    cleanupStatus = "archived"
	cleanupAbsent      cleanupStatus = "already_removed"
	cleanupFailed      cleanupStatus = "error"
)

type cleanupItem struct {
	Type   string        `json:"type"`
	Name   string        `json:"name"`
	Status cleanupStatus `json:"status"`
	Error  string        `json:"error,omitempty"`
}

type cleanupProjectResult struct {
	Name       string        `json:"name"`
	PropertyID string        `json:"property_id"`
	Items      []cleanupItem `json:"items"`
	Cancelled  bool          `json:"cancelled,omitempty"`
}

type cleanupResult struct {
	Operation string                 `json:"operation"`
	Success   bool                   `json:"success"`
	DryRun    bool                   `json:"dry_run"`
	Projects  []cleanupProjectResult `json:"projects"`
	Error     string                 `json:"error,omitempty"`
}

func runCleanup(cmd *cobra.Command, _ []string) error {
	if cleanupFormat != "table" && cleanupFormat != "json" {
		return fmt.Errorf("invalid --format %q: must be table or json", cleanupFormat)
	}
	return executeCleanup(cmd.InOrStdin(), cmd.OutOrStdout(), cmd.ErrOrStderr(), cleanupConfigPath, cleanupProject, cleanupAllProjects, cleanupOptions{
		kind: cleanupType, dryRun: cleanupDryRun, yes: cleanupYes, json: cleanupFormat == "json",
	})
}

func executeCleanup(in io.Reader, out, stderr io.Writer, cfgPath, project string, all bool, opts cleanupOptions) error {
	if err := validateCleanupType(opts.kind); err != nil {
		return err
	}
	if opts.json && !opts.dryRun && !opts.yes {
		return errors.New("cleanup --format json requires --yes or --dry-run")
	}
	projects, err := loadProjects(cfgPath, project, all)
	if err != nil {
		return err
	}

	var client cleanupClient
	if !opts.dryRun {
		var clientOpts []ga4.ClientOption
		if opts.json {
			clientOpts = append(clientOpts, ga4.WithLogger(slog.New(slog.NewTextHandler(stderr, nil))))
		}
		ga4Client, err := newGA4Client(clientOpts...)
		if err != nil {
			return err
		}
		defer ga4Client.Close()
		client = ga4Client
	}
	return runCleanupBatch(in, out, projects, client, opts)
}

type cleanupGroup struct {
	kind, preview, column, action, already string
	names                                  []string
	planned, applied                       cleanupStatus
	remove                                 func(string, string) error
}

func runCleanupBatch(in io.Reader, out io.Writer, projects []*config.ProjectConfig, client cleanupClient, opts cleanupOptions) error {
	display := out
	if opts.json {
		display = io.Discard
	}
	_, _ = fmt.Fprintln(display, "🧹 GA4 Manager - Cleanup")
	reader := bufio.NewReader(in)
	result := cleanupResult{Operation: "cleanup", Success: true, DryRun: opts.dryRun, Projects: make([]cleanupProjectResult, 0, len(projects))}
	var applied, failed, cancelled int

	for _, cfg := range projects {
		project, count, err := cleanProject(reader, display, cfg, client, opts)
		if err != nil {
			return fmt.Errorf("cleanup stopped at project %q after applying %d item(s): %w", cfg.Project.Name, applied, err)
		}
		result.Projects = append(result.Projects, project)
		for _, item := range project.Items {
			if item.Status == cleanupDeleted || item.Status == cleanupArchived {
				applied++
			}
		}
		failed += count
		if project.Cancelled {
			cancelled++
		}
	}

	switch {
	case failed > 0 && cancelled > 0:
		result.Error = fmt.Sprintf("cleanup failed for %d item(s) and was cancelled for %d project(s)", failed, cancelled)
	case failed > 0:
		result.Error = fmt.Sprintf("cleanup failed for %d item(s)", failed)
	case cancelled > 0:
		result.Error = fmt.Sprintf("cleanup cancelled for %d project(s)", cancelled)
	}
	result.Success = result.Error == ""
	if opts.json {
		if err := json.NewEncoder(out).Encode(result); err != nil {
			return fmt.Errorf("encode cleanup result: %w", err)
		}
	}
	if !result.Success {
		return errors.New(result.Error)
	}
	if opts.dryRun {
		_, _ = fmt.Fprintln(display, "Dry-run complete! No changes were applied.")
	} else {
		_, _ = fmt.Fprintln(display, "Cleanup complete!")
	}
	return nil
}

func cleanProject(in *bufio.Reader, out io.Writer, cfg *config.ProjectConfig, client cleanupClient, opts cleanupOptions) (cleanupProjectResult, int, error) {
	project := cleanupProjectResult{Name: cfg.Project.Name, PropertyID: cfg.GetPropertyID(), Items: []cleanupItem{}}
	groups := []cleanupGroup{
		{kind: "conversions", preview: "Conversion Events to Remove", column: "Event Name", action: "Removing conversion events", already: "removed", names: cfg.Cleanup.ConversionsToRemove, planned: cleanupWillDelete, applied: cleanupDeleted},
		{kind: "dimensions", preview: "Custom Dimensions to Remove", column: "Parameter Name", action: "Archiving custom dimensions", already: "archived", names: cfg.Cleanup.DimensionsToRemove, planned: cleanupWillArchive, applied: cleanupArchived},
		{kind: "metrics", preview: "Custom Metrics to Remove", column: "Parameter Name", action: "Archiving custom metrics", already: "archived", names: cfg.Cleanup.MetricsToRemove, planned: cleanupWillArchive, applied: cleanupArchived},
	}
	if client != nil {
		groups[0].remove = client.DeleteConversion
		groups[1].remove = client.DeleteDimension
		groups[2].remove = client.DeleteMetric
	}

	_, _ = fmt.Fprintf(out, "\n📦 Project: %s (Property: %s)\n", project.Name, project.PropertyID)
	if cfg.Cleanup.Reason != "" {
		_, _ = fmt.Fprintln(out, cfg.Cleanup.Reason)
	}
	var selected []cleanupGroup
	for _, group := range groups {
		if len(group.names) == 0 || (opts.kind != "all" && opts.kind != group.kind) {
			continue
		}
		selected = append(selected, group)
		if opts.json {
			continue
		}
		_, _ = fmt.Fprintf(out, "\n%s:\n", group.preview)
		row := func(name string) []string { return []string{name, "Will be " + string(group.applied)} }
		if err := render.Render(out, render.FormatTable, []string{group.column, "Status"}, group.names, row); err != nil {
			return project, 0, fmt.Errorf("render cleanup preview: %w", err)
		}
	}
	if len(selected) == 0 {
		_, _ = fmt.Fprintln(out, "No cleanup configured for this project")
		return project, 0, nil
	}
	if !opts.dryRun && !opts.yes && !confirmCleanup(in, out) {
		_, _ = fmt.Fprintln(out, "Cleanup cancelled.")
		project.Cancelled = true
		return project, 0, nil
	}

	failed := 0
	for _, group := range selected {
		if !opts.dryRun {
			_, _ = fmt.Fprintf(out, "\n%s...\n", group.action)
		}
		for _, name := range group.names {
			item := cleanupItem{Type: group.kind, Name: name, Status: group.planned}
			if !opts.dryRun {
				err := group.remove(project.PropertyID, name)
				switch {
				case err == nil:
					item.Status = group.applied
					_, _ = fmt.Fprintf(out, "  ✓ %s\n", name)
				case errors.Is(err, ga4.ErrResourceAbsent):
					item.Status = cleanupAbsent
					_, _ = fmt.Fprintf(out, "  ○ %s (already %s)\n", name, group.already)
				default:
					item.Status, item.Error = cleanupFailed, err.Error()
					_, _ = fmt.Fprintf(out, "  ✗ %s: %s\n", name, item.Error)
					failed++
				}
			}
			project.Items = append(project.Items, item)
		}
	}
	if opts.dryRun {
		_, _ = fmt.Fprintln(out, "Dry-run mode enabled - no changes applied")
	}
	return project, failed, nil
}

func confirmCleanup(in *bufio.Reader, out io.Writer) bool {
	yellow := color.New(color.FgYellow).SprintFunc()
	if _, err := fmt.Fprintf(out, "\n%s This will permanently remove/archive the items shown above.\nDo you want to continue? [y/N]: ", yellow("⚠")); err != nil {
		return false
	}
	response, err := in.ReadString('\n')
	if err != nil {
		return false
	}
	response = strings.ToLower(strings.TrimSpace(response))
	return response == "y" || response == "yes"
}

// handleCleanupAction handles the "Cleanup Unused Items" menu action in interactive mode.
func handleCleanupAction() {
	projectPath, err := tui.RunProjectSelector()
	if err != nil {
		if errors.Is(err, tui.ErrBackToMenu) || errors.Is(err, tui.ErrNoProjectSelected) {
			return
		}
		fmt.Fprintf(os.Stderr, "Error selecting project: %v\n", err)
		return
	}

	var cfgPath string
	var all bool

	if projectPath == "--all" {
		all = true
	} else {
		cfgPath = projectPath
	}

	fmt.Println("\n🧹 Running cleanup in dry-run mode (preview only)...")
	fmt.Println("To apply changes, use: ga4 cleanup --config", projectPath)
	fmt.Println()

	if err := executeCleanup(os.Stdin, os.Stdout, os.Stderr, cfgPath, "", all, cleanupOptions{kind: "all", dryRun: true}); err != nil {
		fmt.Fprintf(os.Stderr, "Error running cleanup: %v\n", err)
	}
}

// validateCleanupType ensures cleanup type is valid.
func validateCleanupType(cleanupType string) error {
	validTypes := []string{"conversions", "dimensions", "metrics", "all"}
	for _, vt := range validTypes {
		if cleanupType == vt {
			return nil
		}
	}
	return fmt.Errorf("invalid type '%s': must be one of %v", cleanupType, validTypes)
}
