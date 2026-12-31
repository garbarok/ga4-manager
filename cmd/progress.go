package cmd

import (
	"io"
	"os"

	"github.com/fatih/color"
)

// statusOut is where a command's status lines go: stderr when stdout carries
// machine-readable output (json, csv), so stdout parses as-is.
func statusOut(format string) io.Writer {
	if format == "json" || format == "csv" {
		return os.Stderr
	}
	return os.Stdout
}

// statusf prints one cyan status line to statusOut(format).
func statusf(format, msg string, args ...any) {
	_, _ = color.New(color.FgCyan).Fprintf(statusOut(format), msg+"\n", args...)
}
