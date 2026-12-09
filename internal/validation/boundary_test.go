package validation

import (
	"strings"
	"testing"
)

// Boundary cases found by mutation testing (gremlins): each one fails if a
// comparison in validation.go is moved by one (> to >=, < to <=).

func TestNameLengthBoundaries(t *testing.T) {
	at40 := "a" + strings.Repeat("b", 39)
	if err := ValidateEventName(at40); err != nil {
		t.Errorf("40-char event name rejected: %v", err)
	}
	if err := ValidateEventName(at40 + "c"); err == nil {
		t.Error("41-char event name accepted")
	}
	if err := ValidateParameterName(at40); err != nil {
		t.Errorf("40-char parameter name rejected: %v", err)
	}
	if err := ValidateParameterName(at40 + "c"); err == nil {
		t.Error("41-char parameter name accepted")
	}

	at82 := strings.Repeat("d", 82)
	if err := ValidateDisplayName(at82); err != nil {
		t.Errorf("82-char display name rejected: %v", err)
	}
	if err := ValidateDisplayName(at82 + "d"); err == nil {
		t.Error("83-char display name accepted")
	}
}

func TestDisplayNameCharacterRangeEdges(t *testing.T) {
	// First and last character of every allowed range.
	if err := ValidateDisplayName("az AZ 09 _"); err != nil {
		t.Errorf("range edges rejected: %v", err)
	}
	// The ASCII neighbours just outside each range.
	for _, r := range []string{"`", "{", "@", "[", "/", ":"} {
		if err := ValidateDisplayName("x" + r); err == nil {
			t.Errorf("display name with %q accepted", r)
		}
	}
}

func TestCompositeValidatorsReportEachField(t *testing.T) {
	const okProp, okParam, okDisplay = "123", "user_tier", "User Tier"
	tests := []struct {
		name string
		err  error
	}{
		{"conversion: property", ValidateConversionParams("x", "signup", "ONCE_PER_EVENT")},
		{"conversion: event", ValidateConversionParams(okProp, "1signup", "ONCE_PER_EVENT")},
		{"conversion: counting", ValidateConversionParams(okProp, "signup", "ALWAYS")},
		{"dimension: property", ValidateDimensionParams("x", okParam, okDisplay, "USER")},
		{"dimension: parameter", ValidateDimensionParams(okProp, "user_id", okDisplay, "USER")},
		{"dimension: display", ValidateDimensionParams(okProp, okParam, "Tier!", "USER")},
		{"dimension: scope", ValidateDimensionParams(okProp, okParam, okDisplay, "SESSION")},
		{"metric: property", ValidateMetricParams("x", okParam, okDisplay, "STANDARD", "EVENT")},
		{"metric: parameter", ValidateMetricParams(okProp, "ga_x", okDisplay, "STANDARD", "EVENT")},
		{"metric: display", ValidateMetricParams(okProp, okParam, "", "STANDARD", "EVENT")},
		{"metric: unit", ValidateMetricParams(okProp, okParam, okDisplay, "PARSECS", "EVENT")},
		{"metric: scope", ValidateMetricParams(okProp, okParam, okDisplay, "STANDARD", "SESSION")},
	}
	for _, tt := range tests {
		if tt.err == nil {
			t.Errorf("%s: invalid value accepted", tt.name)
		}
	}

	if err := ValidateConversionParams(okProp, "signup", "once_per_event"); err != nil {
		t.Errorf("valid conversion rejected: %v", err)
	}
	if err := ValidateDimensionParams(okProp, okParam, okDisplay, "user"); err != nil {
		t.Errorf("valid dimension rejected: %v", err)
	}
	if err := ValidateMetricParams(okProp, okParam, okDisplay, "", "EVENT"); err != nil {
		t.Errorf("valid metric rejected: %v", err)
	}
}
