// Package credentials resolves the Google credentials the CLI calls APIs with.
//
// Resolution matches the MCP server (google-auth-library): the file named by
// GOOGLE_APPLICATION_CREDENTIALS when set, otherwise Application Default
// Credentials (the file `gcloud auth application-default login` writes, or the
// metadata server on Google Cloud).
package credentials

import (
	"context"
	"errors"
	"fmt"
	"os"
	"path/filepath"
	"runtime"
	"slices"

	"golang.org/x/oauth2/google"
)

// EnvVar names the environment variable that points at a credentials file.
const EnvVar = "GOOGLE_APPLICATION_CREDENTIALS"

// OAuth scopes the CLI requests.
const (
	AnalyticsEditScope = "https://www.googleapis.com/auth/analytics.edit"
	WebmastersScope    = "https://www.googleapis.com/auth/webmasters"
	CloudPlatformScope = "https://www.googleapis.com/auth/cloud-platform"
)

// ADCLoginCommand creates user ADC with every scope the CLI needs. User
// credentials carry only the scopes granted at login, so a plain
// `gcloud auth application-default login` cannot call Analytics or Search
// Console.
const ADCLoginCommand = "gcloud auth application-default login --scopes=" +
	CloudPlatformScope + "," + AnalyticsEditScope + "," + WebmastersScope

// ErrNotFound reports that neither GOOGLE_APPLICATION_CREDENTIALS nor
// Application Default Credentials are available.
var ErrNotFound = errors.New("no Google credentials found: set " + EnvVar +
	" to a service-account key file, or run `" + ADCLoginCommand + "`")

var placeholderPaths = []string{
	"/path/to/your/credentials.json",
	"/path/to/credentials.json",
	"your-credentials.json",
	"credentials.json",
	"path/to/credentials",
}

// CheckEnvPath validates GOOGLE_APPLICATION_CREDENTIALS when it is set. It
// returns nil when the variable is unset (ADC applies) or names a file.
func CheckEnvPath() error {
	path := os.Getenv(EnvVar)
	if path == "" {
		return nil
	}
	if slices.Contains(placeholderPaths, path) {
		return fmt.Errorf("%s contains a placeholder value (%s): set the real path to your credentials file", EnvVar, path)
	}
	if _, err := os.Stat(path); err != nil {
		if os.IsNotExist(err) {
			return fmt.Errorf("%s file does not exist: %s", EnvVar, path)
		}
		return fmt.Errorf("%s file cannot be read: %w", EnvVar, err)
	}
	return nil
}

// Find returns credentials for scopes: the GOOGLE_APPLICATION_CREDENTIALS file
// when the variable is set, Application Default Credentials otherwise. It
// returns an error wrapping ErrNotFound when neither exists.
func Find(ctx context.Context, scopes ...string) (*google.Credentials, error) {
	if err := CheckEnvPath(); err != nil {
		return nil, err
	}
	creds, err := google.FindDefaultCredentials(ctx, scopes...)
	if err != nil {
		if os.Getenv(EnvVar) != "" {
			return nil, fmt.Errorf("invalid credentials in %s: %w", EnvVar, err)
		}
		return nil, ErrNotFound
	}
	return creds, nil
}

// ADCFilePath is where gcloud stores user Application Default Credentials, as
// golang.org/x/oauth2/google looks it up (it ignores CLOUDSDK_CONFIG).
func ADCFilePath() string {
	const f = "application_default_credentials.json"
	if runtime.GOOS == "windows" {
		return filepath.Join(os.Getenv("APPDATA"), "gcloud", f)
	}
	home := os.Getenv("HOME")
	if home == "" {
		home, _ = os.UserHomeDir()
	}
	return filepath.Join(home, ".config", "gcloud", f)
}

// Source describes where credentials come from, for logs and diagnostics.
func Source() string {
	if path := os.Getenv(EnvVar); path != "" {
		return path
	}
	return "Application Default Credentials (" + ADCFilePath() + ")"
}

// Path returns the credentials file in use: the GOOGLE_APPLICATION_CREDENTIALS
// value, else the gcloud ADC file when it exists, else "".
func Path() string {
	if path := os.Getenv(EnvVar); path != "" {
		return path
	}
	if p := ADCFilePath(); fileExists(p) {
		return p
	}
	return ""
}

func fileExists(p string) bool {
	_, err := os.Stat(p)
	return err == nil
}
