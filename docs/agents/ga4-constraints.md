# GA4 Constraints

Non-obvious constraints that affect what tasks are possible in this codebase.

## Permanently Reserved Parameter Names

Archived GA4 custom dimensions and metrics permanently reserve their parameter name — you cannot reuse the name once archived, even after deletion. Workaround: use a new name (e.g. `user_type_v2`) or un-archive via the GA4 UI.

### Reserved prefixes and names

Enforced in code, so not repeated here: `internal/validation/validation.go` holds the reserved prefixes (`google_`, `ga_`, `firebase_`) and `ReservedParameterNames`. Configs are checked against them when they load (`config.ParseConfig`), so an invalid name never reaches the API. Change the rules there, not in this file.

## Display Names Share One Namespace

Custom dimension and custom metric display names are unique across BOTH kinds combined — a metric whose display_name matches an existing dimension gets 409 ALREADY_EXISTS. Display names may only contain letters, digits, underscores, and spaces. Both rules are enforced at preflight (`internal/setup/preflight.go:ValidateGA4Resources`, `internal/validation/validation.go:ValidateDisplayName`); a 409 at create time surfaces as `ga4.ErrAlreadyExists` and counts as skipped, never created.

## API Limitations

| Resource | Status |
|----------|--------|
| Audiences | Manual creation only — GA4 Admin API does not support programmatic audience creation |
| Search Console Links | Manual only — no API available |
| BigQuery Links | List/retrieve only — no create via API |
| Channel Groups | Fully supported |

## GSC URL Inspection Quota

The Search Console URL Inspection API enforces a **2,000 requests/day** limit per property. The GSC client tracks usage internally and emits warnings at 1,500 (75%) and errors at 1,900 (95%). Quota resets at midnight. Bulk inspection tools (`gsc_monitor_urls`, `gsc_index_coverage`) consume this quota — avoid running them multiple times in a single day on large sites.

Source: `internal/gsc/client.go:QuotaTracker`
