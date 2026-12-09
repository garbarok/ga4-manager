package validation

import (
	"slices"
	"strconv"
	"strings"
	"testing"
	"unicode/utf8"
)

// The fuzz targets state what an accepted value guarantees. `go test` runs
// the seeds; `go test -fuzz=FuzzX ./internal/validation` searches for
// counterexamples (CI runs each for a short time).

func FuzzValidateParameterName(f *testing.F) {
	for _, s := range []string{"user_tier", "a", "session_id", "Session_ID", "google_x", "GA_x", "1abc", "", strings.Repeat("a", 41), "naïve"} {
		f.Add(s)
	}
	f.Fuzz(func(t *testing.T, name string) {
		if ValidateParameterName(name) != nil {
			return
		}
		lower := strings.ToLower(name)
		switch {
		case len(name) == 0 || len(name) > 40:
			t.Fatalf("accepted %q with length %d", name, len(name))
		case !isASCIILetter(name[0]):
			t.Fatalf("accepted %q not starting with a letter", name)
		case strings.IndexFunc(name, func(r rune) bool { return !isWordRune(r) }) >= 0:
			t.Fatalf("accepted %q with a character outside [A-Za-z0-9_]", name)
		case slices.Contains(ReservedParameterNames, lower):
			t.Fatalf("accepted reserved name %q", name)
		}
		for _, p := range reservedPrefixes {
			if strings.HasPrefix(lower, p) {
				t.Fatalf("accepted %q with reserved prefix %q", name, p)
			}
		}
	})
}

func FuzzValidateEventName(f *testing.F) {
	for _, s := range []string{"purchase", "google_x", "Firebase_y", "a1", "", "1a", strings.Repeat("e", 41)} {
		f.Add(s)
	}
	f.Fuzz(func(t *testing.T, name string) {
		if ValidateEventName(name) != nil {
			return
		}
		if len(name) == 0 || len(name) > 40 || !isASCIILetter(name[0]) || strings.IndexFunc(name, func(r rune) bool { return !isWordRune(r) }) >= 0 {
			t.Fatalf("accepted malformed event name %q", name)
		}
		for _, p := range reservedPrefixes {
			if strings.HasPrefix(strings.ToLower(name), p) {
				t.Fatalf("accepted %q with reserved prefix %q", name, p)
			}
		}
	})
}

func FuzzValidateDisplayName(f *testing.F) {
	for _, s := range []string{"User Tier", "a_b 1", "", "émoji", "a-b", strings.Repeat("x", 83)} {
		f.Add(s)
	}
	f.Fuzz(func(t *testing.T, name string) {
		if ValidateDisplayName(name) != nil {
			return
		}
		if name == "" || len(name) > 82 || !utf8.ValidString(name) {
			t.Fatalf("accepted %q", name)
		}
		if strings.IndexFunc(name, func(r rune) bool { return r != ' ' && !isWordRune(r) }) >= 0 {
			t.Fatalf("accepted %q with a character outside letters, digits, _ and space", name)
		}
	})
}

func FuzzValidatePropertyID(f *testing.F) {
	for _, s := range []string{"123456789", "properties/42", "0", "-1", "", "9223372036854775808", "12a"} {
		f.Add(s)
	}
	f.Fuzz(func(t *testing.T, id string) {
		if ValidatePropertyID(id) != nil {
			return
		}
		n, err := strconv.ParseInt(strings.TrimPrefix(id, "properties/"), 10, 64)
		if err != nil || n <= 0 {
			t.Fatalf("accepted %q, which is not a positive int64", id)
		}
	})
}

func isASCIILetter(b byte) bool { return (b >= 'a' && b <= 'z') || (b >= 'A' && b <= 'Z') }

func isWordRune(r rune) bool {
	return r == '_' || (r >= 'a' && r <= 'z') || (r >= 'A' && r <= 'Z') || (r >= '0' && r <= '9')
}
