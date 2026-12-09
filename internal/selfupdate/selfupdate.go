// Package selfupdate replaces the running ga4 binary with a GitHub release
// build, verified against the release's checksums.txt.
package selfupdate

import (
	"archive/tar"
	"archive/zip"
	"bytes"
	"compress/gzip"
	"context"
	"crypto/sha256"
	"encoding/hex"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"net/http"
	"os"
	"path/filepath"
	"runtime"
	"strconv"
	"strings"
	"time"
)

// Updater talks to GitHub releases and the npm registry. The zero value is
// not usable: build one with New. Tests replace the base URLs.
type Updater struct {
	HTTP *http.Client
	// GitHubBase is https://github.com/<owner>/<repo>.
	GitHubBase string
	// NPMRegistry is https://registry.npmjs.org.
	NPMRegistry string
	// Project is the GoReleaser project name used in archive names.
	Project string
	GOOS    string
	GOARCH  string
}

// New returns an Updater for garbarok/ga4-manager on the current platform.
func New() *Updater {
	return &Updater{
		HTTP:        &http.Client{Timeout: 2 * time.Minute},
		GitHubBase:  "https://github.com/garbarok/ga4-manager",
		NPMRegistry: "https://registry.npmjs.org",
		Project:     "ga4-manager",
		GOOS:        runtime.GOOS,
		GOARCH:      runtime.GOARCH,
	}
}

// LatestVersion returns the newest release version without the "v" prefix.
// It reads the redirect of /releases/latest, which needs no API token and
// has no API rate limit.
func (u *Updater) LatestVersion(ctx context.Context) (string, error) {
	client := *u.HTTP
	client.CheckRedirect = func(*http.Request, []*http.Request) error { return http.ErrUseLastResponse }
	req, err := http.NewRequestWithContext(ctx, http.MethodHead, u.GitHubBase+"/releases/latest", nil)
	if err != nil {
		return "", err
	}
	resp, err := client.Do(req)
	if err != nil {
		return "", fmt.Errorf("look up latest release: %w", err)
	}
	_ = resp.Body.Close()
	loc := resp.Header.Get("Location")
	i := strings.LastIndex(loc, "/tag/")
	if i < 0 {
		return "", fmt.Errorf("look up latest release: unexpected response (HTTP %d)", resp.StatusCode)
	}
	return strings.TrimPrefix(loc[i+len("/tag/"):], "v"), nil
}

// LatestMCPVersion returns the latest ga4-manager-mcp version on npm.
func (u *Updater) LatestMCPVersion(ctx context.Context) (string, error) {
	body, err := u.get(ctx, u.NPMRegistry+"/ga4-manager-mcp/latest")
	if err != nil {
		return "", err
	}
	var v struct {
		Version string `json:"version"`
	}
	if err := json.Unmarshal(body, &v); err != nil {
		return "", fmt.Errorf("read npm registry response: %w", err)
	}
	if v.Version == "" {
		return "", errors.New("read npm registry response: no version field")
	}
	return v.Version, nil
}

// ArchiveName is the release archive for version on this platform.
func (u *Updater) ArchiveName(version string) string {
	ext := "tar.gz"
	if u.GOOS == "windows" {
		ext = "zip"
	}
	return fmt.Sprintf("%s-%s-%s-%s.%s", u.Project, version, u.GOOS, u.GOARCH, ext)
}

// Download fetches the release archive for version, checks its SHA-256
// against checksums.txt and returns the ga4 binary inside it.
func (u *Updater) Download(ctx context.Context, version string) ([]byte, error) {
	base := fmt.Sprintf("%s/releases/download/v%s/", u.GitHubBase, version)
	name := u.ArchiveName(version)

	sums, err := u.get(ctx, base+"checksums.txt")
	if err != nil {
		return nil, err
	}
	want := ""
	for _, line := range strings.Split(string(sums), "\n") {
		f := strings.Fields(line)
		if len(f) == 2 && f[1] == name {
			want = f[0]
		}
	}
	if want == "" {
		return nil, fmt.Errorf("release v%s has no build for %s/%s (%s missing from checksums.txt)", version, u.GOOS, u.GOARCH, name)
	}

	archive, err := u.get(ctx, base+name)
	if err != nil {
		return nil, err
	}
	sum := sha256.Sum256(archive)
	if got := hex.EncodeToString(sum[:]); got != want {
		return nil, fmt.Errorf("checksum mismatch for %s: got %s, want %s", name, got, want)
	}

	bin := "ga4"
	if u.GOOS == "windows" {
		bin = "ga4.exe"
	}
	if u.GOOS == "windows" {
		return extractZip(archive, bin)
	}
	return extractTarGz(archive, bin)
}

func (u *Updater) get(ctx context.Context, url string) ([]byte, error) {
	req, err := http.NewRequestWithContext(ctx, http.MethodGet, url, nil)
	if err != nil {
		return nil, err
	}
	resp, err := u.HTTP.Do(req)
	if err != nil {
		return nil, fmt.Errorf("download %s: %w", url, err)
	}
	defer func() { _ = resp.Body.Close() }()
	if resp.StatusCode != http.StatusOK {
		return nil, fmt.Errorf("download %s: HTTP %d", url, resp.StatusCode)
	}
	return io.ReadAll(resp.Body)
}

func extractTarGz(archive []byte, name string) ([]byte, error) {
	gz, err := gzip.NewReader(bytes.NewReader(archive))
	if err != nil {
		return nil, err
	}
	tr := tar.NewReader(gz)
	for {
		h, err := tr.Next()
		if errors.Is(err, io.EOF) {
			return nil, fmt.Errorf("%s not found in archive", name)
		}
		if err != nil {
			return nil, err
		}
		if h.Typeflag == tar.TypeReg && filepath.Base(h.Name) == name {
			return io.ReadAll(tr)
		}
	}
}

func extractZip(archive []byte, name string) ([]byte, error) {
	zr, err := zip.NewReader(bytes.NewReader(archive), int64(len(archive)))
	if err != nil {
		return nil, err
	}
	for _, f := range zr.File {
		if filepath.Base(f.Name) != name {
			continue
		}
		rc, err := f.Open()
		if err != nil {
			return nil, err
		}
		defer func() { _ = rc.Close() }()
		return io.ReadAll(rc)
	}
	return nil, fmt.Errorf("%s not found in archive", name)
}

// Replace writes bin over the executable at path. The new file is written
// next to it and renamed into place, so a failure leaves the old binary.
// Windows cannot overwrite a running executable: the old one is moved to
// <path>.old first.
func Replace(path string, bin []byte) error {
	info, err := os.Stat(path)
	if err != nil {
		return err
	}
	tmp, err := os.CreateTemp(filepath.Dir(path), ".ga4-update-*")
	if err != nil {
		return fmt.Errorf("cannot write next to %s: %w", path, err)
	}
	tmpName := tmp.Name()
	defer func() { _ = os.Remove(tmpName) }()
	if _, err := tmp.Write(bin); err != nil {
		_ = tmp.Close()
		return err
	}
	if err := tmp.Close(); err != nil {
		return err
	}
	if err := os.Chmod(tmpName, info.Mode().Perm()|0o111); err != nil {
		return err
	}
	if runtime.GOOS == "windows" {
		old := path + ".old"
		_ = os.Remove(old)
		if err := os.Rename(path, old); err != nil {
			return err
		}
	}
	return os.Rename(tmpName, path)
}

// Newer reports whether version a is newer than b (X.Y.Z, optional "v").
// A version that does not parse (such as "dev") is older than any release.
func Newer(a, b string) bool {
	pa, okA := parse(a)
	pb, okB := parse(b)
	if !okA {
		return false
	}
	if !okB {
		return true
	}
	for i := range pa {
		if pa[i] != pb[i] {
			return pa[i] > pb[i]
		}
	}
	return false
}

func parse(v string) ([3]int, bool) {
	var out [3]int
	v = strings.TrimPrefix(strings.TrimSpace(v), "v")
	if i := strings.IndexAny(v, "-+"); i >= 0 {
		v = v[:i]
	}
	parts := strings.Split(v, ".")
	if len(parts) != 3 {
		return out, false
	}
	for i, p := range parts {
		n, err := strconv.Atoi(p)
		if err != nil {
			return out, false
		}
		out[i] = n
	}
	return out, true
}
