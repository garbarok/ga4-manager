package selfupdate

import (
	"archive/tar"
	"bytes"
	"compress/gzip"
	"context"
	"crypto/sha256"
	"encoding/hex"
	"fmt"
	"net/http"
	"net/http/httptest"
	"os"
	"path/filepath"
	"strings"
	"testing"
)

func tarGz(t *testing.T, files map[string]string) []byte {
	t.Helper()
	var buf bytes.Buffer
	gz := gzip.NewWriter(&buf)
	tw := tar.NewWriter(gz)
	for name, body := range files {
		if err := tw.WriteHeader(&tar.Header{Name: name, Mode: 0o755, Size: int64(len(body)), Typeflag: tar.TypeReg}); err != nil {
			t.Fatal(err)
		}
		_, _ = tw.Write([]byte(body))
	}
	_ = tw.Close()
	_ = gz.Close()
	return buf.Bytes()
}

func newServer(t *testing.T, archive []byte, sum string) *httptest.Server {
	t.Helper()
	mux := http.NewServeMux()
	mux.HandleFunc("/releases/latest", func(w http.ResponseWriter, r *http.Request) {
		http.Redirect(w, r, "/releases/tag/v9.1.0", http.StatusFound)
	})
	mux.HandleFunc("/releases/download/v9.1.0/checksums.txt", func(w http.ResponseWriter, r *http.Request) {
		_, _ = fmt.Fprintf(w, "%s  ga4-manager-9.1.0-linux-amd64.tar.gz\nabc  ga4-manager-9.1.0-darwin-arm64.tar.gz\n", sum)
	})
	mux.HandleFunc("/releases/download/v9.1.0/ga4-manager-9.1.0-linux-amd64.tar.gz", func(w http.ResponseWriter, r *http.Request) {
		_, _ = w.Write(archive)
	})
	mux.HandleFunc("/ga4-manager-mcp/latest", func(w http.ResponseWriter, r *http.Request) {
		_, _ = w.Write([]byte(`{"name":"ga4-manager-mcp","version":"9.1.0"}`))
	})
	return httptest.NewServer(mux)
}

func testUpdater(srv *httptest.Server) *Updater {
	u := New()
	u.HTTP = srv.Client()
	u.GitHubBase = srv.URL
	u.NPMRegistry = srv.URL
	u.GOOS, u.GOARCH = "linux", "amd64"
	return u
}

func TestDownloadVerifiesAndExtracts(t *testing.T) {
	archive := tarGz(t, map[string]string{"README.md": "x", "ga4": "new-binary"})
	sum := sha256.Sum256(archive)
	srv := newServer(t, archive, hex.EncodeToString(sum[:]))
	defer srv.Close()
	u := testUpdater(srv)

	v, err := u.LatestVersion(context.Background())
	if err != nil || v != "9.1.0" {
		t.Fatalf("LatestVersion = %q, %v", v, err)
	}
	bin, err := u.Download(context.Background(), v)
	if err != nil || string(bin) != "new-binary" {
		t.Fatalf("Download = %q, %v", bin, err)
	}
	if mv, err := u.LatestMCPVersion(context.Background()); err != nil || mv != "9.1.0" {
		t.Fatalf("LatestMCPVersion = %q, %v", mv, err)
	}
}

func TestDownloadRejectsChecksumMismatch(t *testing.T) {
	archive := tarGz(t, map[string]string{"ga4": "tampered"})
	srv := newServer(t, archive, strings.Repeat("0", 64))
	defer srv.Close()
	_, err := testUpdater(srv).Download(context.Background(), "9.1.0")
	if err == nil || !strings.Contains(err.Error(), "checksum mismatch") {
		t.Fatalf("want checksum mismatch, got %v", err)
	}
}

func TestDownloadMissingPlatform(t *testing.T) {
	srv := newServer(t, nil, "x")
	defer srv.Close()
	u := testUpdater(srv)
	u.GOOS = "plan9"
	_, err := u.Download(context.Background(), "9.1.0")
	if err == nil || !strings.Contains(err.Error(), "no build for plan9/amd64") {
		t.Fatalf("want missing platform error, got %v", err)
	}
}

func TestReplace(t *testing.T) {
	path := filepath.Join(t.TempDir(), "ga4")
	if err := os.WriteFile(path, []byte("old"), 0o755); err != nil {
		t.Fatal(err)
	}
	if err := Replace(path, []byte("new")); err != nil {
		t.Fatal(err)
	}
	got, _ := os.ReadFile(path)
	info, _ := os.Stat(path)
	if string(got) != "new" || info.Mode().Perm()&0o100 == 0 {
		t.Fatalf("got %q mode %v", got, info.Mode())
	}
	if entries, _ := os.ReadDir(filepath.Dir(path)); len(entries) != 1 {
		t.Fatalf("temp file left behind: %v", entries)
	}
}

func TestNewer(t *testing.T) {
	cases := []struct {
		a, b string
		want bool
	}{
		{"5.2.0", "5.1.0", true},
		{"5.2.0", "v5.2.0", false},
		{"5.10.0", "5.9.9", true},
		{"5.1.0", "5.2.0", false},
		{"5.2.0", "dev", true},
		{"dev", "5.2.0", false},
		{"5.2.0", "v5.0.1-3-gabc", true},
	}
	for _, c := range cases {
		if got := Newer(c.a, c.b); got != c.want {
			t.Errorf("Newer(%q, %q) = %v, want %v", c.a, c.b, got, c.want)
		}
	}
}
