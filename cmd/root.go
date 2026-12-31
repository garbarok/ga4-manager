package cmd

import (
	"context"
	"errors"
	"fmt"
	"log"
	"os"
	"slices"

	"github.com/garbarok/ga4-manager/internal/credentials"
	"github.com/joho/godotenv"
	"github.com/spf13/cobra"
)

// Version is set via ldflags during build
var Version = "dev"

var rootCmd = &cobra.Command{
	Use:   "ga4",
	Short: "GA4 Manager - Manage your Google Analytics 4 properties",
	Long: `GA4 Manager is a CLI tool to manage your Google Analytics 4 properties.

It helps you automate:
- Setting up conversions
- Creating custom dimensions
- Creating custom metrics
- Managing audiences
- Running quick reports
- Cleaning up unused configurations

Configure your projects using YAML config files.`,
	// Subcommands with their own PersistentPreRun (gsc) replace this one.
	PersistentPreRun: func(cmd *cobra.Command, args []string) {
		// Flags parsed fine; a failure from here on is a runtime error (API,
		// config), so print the error without the usage text.
		cmd.SilenceUsage = true
		if needsCredentials(cmd) {
			validateCredentials()
		}
	},
	Run: func(cmd *cobra.Command, args []string) {
		// If no subcommand is provided, launch interactive mode
		RunInteractive()
	},
}

// needsCredentials reports whether cmd talks to Google. Help, version and
// shell completion must stay silent: their output is read by people and tools.
func needsCredentials(cmd *cobra.Command) bool {
	switch cmd.Name() {
	case "cleanup":
		return !cleanupDryRun
	case "help", "completion", "update", cobra.ShellCompRequestCmd, cobra.ShellCompNoDescRequestCmd:
		return false
	}
	return true
}

func Execute() {
	if err := rootCmd.Execute(); err != nil {
		fmt.Fprintln(os.Stderr, err)
		os.Exit(1)
	}
}

func init() {
	rootCmd.Version = Version
	loadEnvironmentConfig()
	// Credentials are checked in PersistentPreRun, and the configs/ scaffold is
	// created only by interactive mode: doing either here ran on every
	// invocation, wrote a welcome banner to stdout (corrupting JSON output read
	// by the MCP server) and created configs/ in whatever directory ga4 ran from.
}

// loadEnvironmentConfig loads environment from .env if present.
func loadEnvironmentConfig() {
	if err := godotenv.Load(); err != nil {
		if !os.IsNotExist(err) {
			log.Printf("Warning: Error loading .env file: %v\n", err)
		}
	}
}

// validateCredentials warns on stderr when no usable credentials are
// configured: GOOGLE_APPLICATION_CREDENTIALS when set, gcloud Application
// Default Credentials otherwise. It stays silent when either works.
func validateCredentials() {
	projectID := os.Getenv("GOOGLE_CLOUD_PROJECT")

	if _, err := credentials.Find(context.Background(), credentials.AnalyticsEditScope); err != nil {
		fmt.Fprintf(os.Stderr, "⚠️  %v\n", err)
		if errors.Is(err, credentials.ErrNotFound) {
			fmt.Fprintln(os.Stderr, "   📖 Setup guide: https://github.com/garbarok/ga4-manager#installation")
		}
	}

	// Validate project ID is not a placeholder
	if projectID != "" {
		projectPlaceholders := []string{
			"your-gcp-project-id",
			"your-project-id",
			"project-id",
		}
		if slices.Contains(projectPlaceholders, projectID) {
			fmt.Fprintln(os.Stderr, "⚠️  GOOGLE_CLOUD_PROJECT contains a placeholder value")
			fmt.Fprintf(os.Stderr, "   Found: %s\n", projectID)
			fmt.Fprintln(os.Stderr, "   Please set your actual GCP project ID")
		}
	}
}
