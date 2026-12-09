package cmd

import (
	"bytes"
	"encoding/json"
	"flag"
	"os"
	"path/filepath"
	"sort"
	"strings"
	"testing"

	"github.com/spf13/cobra"
	"github.com/spf13/pflag"
)

var updateGolden = flag.Bool("update", false, "rewrite golden files")

// cliSurfaceGolden is the contract between this CLI and the MCP server in
// mcp/: every command path and the flags it accepts. The MCP contract test
// (mcp/src/cli/contract.test.ts) checks every argv the server builds against
// it, so renaming a flag or command here fails there instead of in production.
const cliSurfaceGolden = "../testdata/cli-surface.json"

type surfaceFlag struct {
	Type      string `json:"type"`
	Shorthand string `json:"shorthand,omitempty"`
}

type surfaceCommand struct {
	Flags map[string]surfaceFlag `json:"flags"`
}

func collectSurface(c *cobra.Command, prefix string, out map[string]surfaceCommand) {
	path := strings.TrimSpace(prefix + " " + c.Name())
	if c != rootCmd {
		flags := map[string]surfaceFlag{}
		add := func(f *pflag.Flag) {
			flags[f.Name] = surfaceFlag{Type: f.Value.Type(), Shorthand: f.Shorthand}
		}
		c.LocalFlags().VisitAll(add)
		c.InheritedFlags().VisitAll(add)
		out[strings.TrimPrefix(path, rootCmd.Name()+" ")] = surfaceCommand{Flags: flags}
	}
	for _, sub := range c.Commands() {
		if sub.Name() == "help" || sub.Name() == "completion" {
			continue
		}
		collectSurface(sub, path, out)
	}
}

func TestCLISurfaceGolden(t *testing.T) {
	surface := map[string]surfaceCommand{}
	collectSurface(rootCmd, "", surface)

	keys := make([]string, 0, len(surface))
	for k := range surface {
		keys = append(keys, k)
	}
	sort.Strings(keys)
	if len(keys) == 0 {
		t.Fatal("no commands collected")
	}

	got, err := json.MarshalIndent(surface, "", "  ")
	if err != nil {
		t.Fatal(err)
	}
	got = append(got, '\n')

	path := filepath.FromSlash(cliSurfaceGolden)
	if *updateGolden {
		if err := os.WriteFile(path, got, 0o644); err != nil {
			t.Fatal(err)
		}
		return
	}
	want, err := os.ReadFile(path)
	if err != nil {
		t.Fatalf("read %s: %v (run: go test ./cmd -run TestCLISurfaceGolden -update)", path, err)
	}
	if !bytes.Equal(got, want) {
		t.Fatalf("CLI surface changed. If intended, run:\n  go test ./cmd -run TestCLISurfaceGolden -update\nand make sure the MCP contract test (cd mcp && pnpm exec vitest run src/cli/contract.test.ts) still passes.")
	}
}
