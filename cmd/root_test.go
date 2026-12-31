package cmd

import (
	"io"
	"os"
	"path/filepath"
	"strings"
	"testing"

	"github.com/garbarok/ga4-manager/internal/credentials/credtest"
	"github.com/spf13/cobra"
)

func TestNeedsCredentials(t *testing.T) {
	tests := []struct {
		name string
		want bool
	}{
		{"help", false},
		{"completion", false},
		{cobra.ShellCompRequestCmd, false},
		{cobra.ShellCompNoDescRequestCmd, false},
		{"report", true},
		{"setup", true},
	}
	for _, tt := range tests {
		t.Run(tt.name, func(t *testing.T) {
			if got := needsCredentials(&cobra.Command{Use: tt.name}); got != tt.want {
				t.Errorf("needsCredentials(%q) = %v, want %v", tt.name, got, tt.want)
			}
		})
	}
}

// Running any command must not scaffold configs/ in the working directory:
// the MCP server runs ga4 from the user's project folder.
func TestRootDoesNotCreateConfigsDir(t *testing.T) {
	dir := t.TempDir()
	t.Chdir(dir)
	t.Setenv("GOOGLE_APPLICATION_CREDENTIALS", "")

	for _, args := range [][]string{{"--version"}, {"help"}} {
		rootCmd.SetArgs(args)
		rootCmd.SetOut(new(discard))
		rootCmd.SetErr(new(discard))
		if err := rootCmd.Execute(); err != nil {
			t.Fatalf("ga4 %v: %v", args, err)
		}
	}
	rootCmd.SetArgs(nil)

	if _, err := os.Stat(filepath.Join(dir, "configs")); !os.IsNotExist(err) {
		t.Fatalf("configs/ was created in the working directory (stat err: %v)", err)
	}
}

type discard struct{}

func (*discard) Write(p []byte) (int, error) { return len(p), nil }

// captureStderr returns what fn writes to os.Stderr.
func captureStderr(t *testing.T, fn func()) string {
	t.Helper()
	r, w, err := os.Pipe()
	if err != nil {
		t.Fatal(err)
	}
	orig := os.Stderr
	os.Stderr = w
	defer func() { os.Stderr = orig }()
	fn()
	_ = w.Close()
	out, _ := io.ReadAll(r)
	return string(out)
}

// With GOOGLE_APPLICATION_CREDENTIALS unset, gcloud ADC is enough: no warning.
func TestValidateCredentials_ADCIsSilent(t *testing.T) {
	credtest.UserADC(t)
	t.Setenv("GOOGLE_CLOUD_PROJECT", "")
	if out := captureStderr(t, validateCredentials); out != "" {
		t.Fatalf("validateCredentials printed with ADC available:\n%s", out)
	}
}

func TestValidateCredentials_NoneNamesBothOptions(t *testing.T) {
	credtest.NoCredentials(t)
	out := captureStderr(t, validateCredentials)
	for _, want := range []string{"GOOGLE_APPLICATION_CREDENTIALS", "gcloud auth application-default login --scopes="} {
		if !strings.Contains(out, want) {
			t.Errorf("warning does not mention %q:\n%s", want, out)
		}
	}
}

func TestValidateCredentials_MissingFile(t *testing.T) {
	credtest.UserADC(t)
	t.Setenv("GOOGLE_APPLICATION_CREDENTIALS", "/nonexistent/key.json")
	if out := captureStderr(t, validateCredentials); !strings.Contains(out, "does not exist") {
		t.Fatalf("missing key file not reported:\n%s", out)
	}
}
