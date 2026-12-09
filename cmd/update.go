package cmd

import (
	"context"
	"fmt"
	"os"
	"path/filepath"
	"strings"
	"time"

	"github.com/fatih/color"
	"github.com/spf13/cobra"

	"github.com/garbarok/ga4-manager/internal/selfupdate"
)

var (
	updateCheck   bool
	updateVersion string
	updateForce   bool
)

var updateCmd = &cobra.Command{
	Use:   "update",
	Short: "Update ga4 to the latest release",
	Long: `Download the latest ga4 release for this platform from GitHub, verify it
against the release's checksums.txt and replace this binary.

Also reports the latest MCP server (ga4-manager-mcp) on npm. MCP clients that
run "npx -y ga4-manager-mcp@latest" pick it up the next time the server starts.

Examples:
  ga4 update            # install the latest release
  ga4 update --check    # only report whether a newer release exists
  ga4 update --version 5.2.0`,
	Args: cobra.NoArgs,
	RunE: runUpdate,
}

func init() {
	rootCmd.AddCommand(updateCmd)
	updateCmd.Flags().BoolVar(&updateCheck, "check", false, "Only report the installed and latest versions")
	updateCmd.Flags().StringVar(&updateVersion, "version", "", "Install this version (X.Y.Z) instead of the latest")
	updateCmd.Flags().BoolVar(&updateForce, "force", false, "Reinstall even when up to date, or replace a development build")
}

func runUpdate(cmd *cobra.Command, args []string) error {
	ctx, cancel := context.WithTimeout(cmd.Context(), 5*time.Minute)
	defer cancel()
	u := selfupdate.New()
	current := strings.TrimPrefix(Version, "v")

	target := strings.TrimPrefix(updateVersion, "v")
	if target == "" {
		latest, err := u.LatestVersion(ctx)
		if err != nil {
			return err
		}
		target = latest
	}

	label := "latest"
	if updateVersion != "" {
		label = "target"
	}
	fmt.Printf("ga4 installed: %s\n", Version)
	fmt.Printf("ga4 %s:    %s\n", label, target)
	defer reportMCP(ctx, u)

	newer := selfupdate.Newer(target, current)
	if updateCheck {
		if newer {
			color.Yellow("A newer ga4 is available: run ga4 update")
		} else {
			color.Green("✓ ga4 is up to date")
		}
		return nil
	}
	if current == target && !updateForce {
		color.Green("✓ ga4 is up to date")
		return nil
	}
	if Version == "dev" && !updateForce {
		return fmt.Errorf("this ga4 was built from source (version dev): update it with 'git pull && make build', or pass --force to replace it with the release")
	}
	if updateVersion == "" && !newer && !updateForce {
		color.Green("✓ ga4 is newer than the latest release")
		return nil
	}

	exe, err := os.Executable()
	if err != nil {
		return err
	}
	if resolved, err := filepath.EvalSymlinks(exe); err == nil {
		exe = resolved
	}

	color.Cyan("Downloading %s...", u.ArchiveName(target))
	bin, err := u.Download(ctx, target)
	if err != nil {
		return err
	}
	if err := selfupdate.Replace(exe, bin); err != nil {
		return fmt.Errorf("replace %s: %w", exe, err)
	}
	color.Green("✓ ga4 updated to %s (%s), checksum verified", target, exe)
	return nil
}

// reportMCP prints the latest MCP server on npm. Best effort: npm being
// unreachable never fails the update.
func reportMCP(ctx context.Context, u *selfupdate.Updater) {
	v, err := u.LatestMCPVersion(ctx)
	if err != nil {
		return
	}
	fmt.Println()
	fmt.Printf("MCP server (ga4-manager-mcp) latest on npm: %s\n", v)
	fmt.Println("  npx -y ga4-manager-mcp@latest: restart the server to load it (Claude Code: /mcp, then Reconnect)")
	fmt.Println("  global install: npm install -g ga4-manager-mcp@latest")
	fmt.Println("  .mcpb bundle: reinstall it from the GitHub release")
}
