package cmd

import (
	"os"
	"testing"
)

func TestStatusOut(t *testing.T) {
	for format, want := range map[string]*os.File{
		"json": os.Stderr, "csv": os.Stderr,
		"table": os.Stdout, "markdown": os.Stdout,
	} {
		if got := statusOut(format); got != want {
			t.Errorf("statusOut(%q) = %v, want %v", format, got, want)
		}
	}
}
