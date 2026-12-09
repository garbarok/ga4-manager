package cmd

import (
	"os"
	"path/filepath"
	"testing"

	"github.com/garbarok/ga4-manager/internal/config"
)

// setup must report the file it actually loaded, resolved the same way as
// every other --project flag, not a path rebuilt from the name.
func TestLoadProjectConfigsReportsResolvedPath(t *testing.T) {
	dir := t.TempDir()
	t.Setenv(config.ConfigDirEnv, dir)
	path := filepath.Join(dir, "site.yaml")
	if err := os.WriteFile(path, []byte("project:\n  name: site\nga4:\n  property_id: \"123456789\"\n"), 0o600); err != nil {
		t.Fatal(err)
	}
	_, paths, err := loadProjectConfigs("", "site", false)
	if err != nil {
		t.Fatal(err)
	}
	want, _ := config.ResolveConfigPath("site")
	if len(paths) != 1 || paths[0] != want || want != path {
		t.Fatalf("paths = %v, want [%s] (resolver gave %s)", paths, path, want)
	}
}
