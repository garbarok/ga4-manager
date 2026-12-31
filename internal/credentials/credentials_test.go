package credentials_test

import (
	"context"
	"errors"
	"os"
	"path/filepath"
	"strings"
	"testing"

	. "github.com/garbarok/ga4-manager/internal/credentials"
	"github.com/garbarok/ga4-manager/internal/credentials/credtest"
)

func TestFind_FallsBackToADCWhenEnvUnset(t *testing.T) {
	path := credtest.UserADC(t)

	creds, err := Find(context.Background(), WebmastersScope)
	if err != nil {
		t.Fatalf("Find with ADC available: %v", err)
	}
	if creds == nil || creds.TokenSource == nil {
		t.Fatal("Find returned no token source")
	}
	if got := Path(); got != path {
		t.Errorf("Path() = %q, want ADC file %q", got, path)
	}
}

func TestFind_NoCredentials(t *testing.T) {
	if os.Getenv("GCE_METADATA_HOST") != "" {
		t.Skip("metadata server configured")
	}
	credtest.NoCredentials(t)

	_, err := Find(context.Background(), WebmastersScope)
	if !errors.Is(err, ErrNotFound) {
		t.Fatalf("Find with nothing available: err = %v, want ErrNotFound", err)
	}
	for _, want := range []string{EnvVar, "gcloud auth application-default login", WebmastersScope, AnalyticsEditScope} {
		if !strings.Contains(err.Error(), want) {
			t.Errorf("error %q does not mention %q", err, want)
		}
	}
	if got := Path(); got != "" {
		t.Errorf("Path() = %q, want empty", got)
	}
}

func TestFind_EnvVarWins(t *testing.T) {
	credtest.UserADC(t)
	t.Setenv(EnvVar, "/nonexistent/creds.json")

	_, err := Find(context.Background(), WebmastersScope)
	if err == nil || !strings.Contains(err.Error(), "does not exist") {
		t.Fatalf("err = %v, want missing-file error (no silent ADC fallback)", err)
	}
}

func TestCheckEnvPath(t *testing.T) {
	existing := filepath.Join(t.TempDir(), "key.json")
	if err := os.WriteFile(existing, []byte("{}"), 0o600); err != nil {
		t.Fatal(err)
	}
	tests := []struct {
		value   string
		wantErr string
	}{
		{"", ""},
		{existing, ""},
		{"/path/to/your/credentials.json", "placeholder"},
		{"credentials.json", "placeholder"},
		{"/nonexistent/key.json", "does not exist"},
	}
	for _, tt := range tests {
		t.Run(tt.value, func(t *testing.T) {
			t.Setenv(EnvVar, tt.value)
			err := CheckEnvPath()
			if tt.wantErr == "" {
				if err != nil {
					t.Fatalf("CheckEnvPath() = %v, want nil", err)
				}
				return
			}
			if err == nil || !strings.Contains(err.Error(), tt.wantErr) {
				t.Fatalf("CheckEnvPath() = %v, want error containing %q", err, tt.wantErr)
			}
		})
	}
}
