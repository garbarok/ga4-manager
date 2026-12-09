package ga4

import (
	"fmt"
	"net/http"
	"net/http/httptest"
	"testing"

	"github.com/stretchr/testify/require"
	admin "google.golang.org/api/analyticsadmin/v1alpha"
	"google.golang.org/api/googleapi"
	"google.golang.org/api/option"
)

func TestDeleteConversionFindsLaterPageAndHandlesConcurrentRemoval(t *testing.T) {
	server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		w.Header().Set("Content-Type", "application/json")
		switch {
		case r.Method == http.MethodGet && r.URL.Path == "/v1alpha/properties/123456789/conversionEvents":
			if r.URL.Query().Get("pageToken") == "next" {
				_, _ = fmt.Fprint(w, `{"conversionEvents":[{"name":"properties/123456789/conversionEvents/456","eventName":"old_event"}]}`)
			} else {
				_, _ = fmt.Fprint(w, `{"nextPageToken":"next"}`)
			}
		case r.Method == http.MethodDelete && r.URL.Path == "/v1alpha/properties/123456789/conversionEvents/456":
			w.WriteHeader(http.StatusNotFound)
			_, _ = fmt.Fprint(w, `{"error":{"code":404,"message":"Event no longer exists"}}`)
		default:
			t.Errorf("unexpected request: %s %s", r.Method, r.URL)
			w.WriteHeader(http.StatusBadRequest)
		}
	}))
	defer server.Close()

	svc, err := admin.NewService(t.Context(), option.WithEndpoint(server.URL), option.WithoutAuthentication())
	require.NoError(t, err)
	client := newTestClient(&realAdminAPI{svc: svc})

	err = client.DeleteConversion("123456789", "old_event")
	require.ErrorIs(t, err, ErrResourceAbsent)
	var apiErr *googleapi.Error
	require.ErrorAs(t, err, &apiErr, "must have reached the delete endpoint after reading the second page")
	require.Equal(t, http.StatusNotFound, apiErr.Code)
}

func TestDeleteConversionDoesNotTreatPropertyLookupFailureAsAbsent(t *testing.T) {
	apiErr := &googleapi.Error{Code: http.StatusNotFound, Message: "Property not found"}
	fake := &fakeAdminAPI{listConvErr: apiErr}
	client := newTestClient(fake)
	err := client.DeleteConversion("123456789", "old_event")
	require.ErrorIs(t, err, apiErr)
	require.NotErrorIs(t, err, ErrResourceAbsent)
	require.Zero(t, fake.deleteConvCalls)
}
