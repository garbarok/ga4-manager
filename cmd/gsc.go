package cmd

import (
	"os"

	"github.com/fatih/color"
	"github.com/garbarok/ga4-manager/internal/credentials"
	"github.com/spf13/cobra"
)

var gscCmd = &cobra.Command{
	Use:   "gsc",
	Short: "Google Search Console operations",
	Long: `Manage your Google Search Console properties.

Available operations:
- Submit and manage sitemaps
- Inspect URLs for indexing status
- Generate search analytics reports

Requires a verified site in Google Search Console and proper authentication.`,
	PersistentPreRun: func(cmd *cobra.Command, args []string) {
		// Runtime errors (API, config) print without the usage text.
		cmd.SilenceUsage = true
		// GOOGLE_APPLICATION_CREDENTIALS when set, gcloud Application Default
		// Credentials otherwise.
		if _, err := credentials.Find(cmd.Context(), credentials.WebmastersScope); err != nil {
			color.Red("✗ %v", err)
			os.Exit(1)
		}
	},
}

func init() {
	rootCmd.AddCommand(gscCmd)
}
