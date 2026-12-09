// Package credtest sets up credential environments for tests.
package credtest

import (
	"os"
	"path/filepath"
	"testing"

	"github.com/garbarok/ga4-manager/internal/credentials"
)

// NoCredentials unsets GOOGLE_APPLICATION_CREDENTIALS and points HOME at an
// empty directory, so no ADC file is found.
func NoCredentials(t *testing.T) {
	t.Helper()
	home := t.TempDir()
	t.Setenv("HOME", home)
	t.Setenv("APPDATA", home)
	t.Setenv(credentials.EnvVar, "")
}

// UserADC is NoCredentials plus a user ADC file where
// `gcloud auth application-default login` writes it. It returns the path.
func UserADC(t *testing.T) string {
	t.Helper()
	NoCredentials(t)
	path := credentials.ADCFilePath()
	if err := os.MkdirAll(filepath.Dir(path), 0o700); err != nil {
		t.Fatal(err)
	}
	const adc = `{"type":"authorized_user","client_id":"id.apps.googleusercontent.com","client_secret":"secret","refresh_token":"refresh"}`
	if err := os.WriteFile(path, []byte(adc), 0o600); err != nil {
		t.Fatal(err)
	}
	return path
}
