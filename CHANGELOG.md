# Changelog

All notable changes to GA4 Manager will be documented in this file.

The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.0.0/),
and this project adheres to [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

## [Unreleased]

### Added
- `ga4 gsc analytics run`: when the rows reach `--limit`, `metadata.truncated` is true and one extra request without dimensions adds `site_totals` (clicks, impressions, CTR and position, which is left out for `--scope generativeAi`), taken before the row filters. Table and markdown output add a one-line note. `aggregates` still sum the returned rows; a complete result makes no extra request and its JSON is unchanged.
- `ga4 update`: replaces the binary with the latest GitHub release (or `--version X.Y.Z`) after checking it against `checksums.txt`. `--check` only reports versions. It also prints the latest `ga4-manager-mcp` version on npm and how each MCP install picks it up. Development builds need `--force`.
- `ga4 gsc analytics run --scope generativeAi`: clicks, impressions and CTR from AI Overviews, AI Mode and Discover generative AI only (Search Console API, December 2026). Data from 2026-05-18; no position and no `query` dimension. `--type` picks the search type (`web`, `image`, `video`, `news`, `discover`, `googleNews`, `webMultimodal`); `generativeAi` takes `web`, `webMultimodal` or `discover`. The Go SDK lacks the `scope` field, so these queries are sent as raw JSON with the same ADC credentials.
- Platform properties (`sc-creator-profile:…`, YouTube, Instagram, TikTok or X profiles) are accepted as `search_console.site_url` and marked in `ga4 gsc whoami` (`platform` in JSON).
- **OpenSEO parity in the MCP server and the new `ga4m` CLI.** Covers the site crawl audit with Lighthouse, Search Console × GA4 page opportunities, change impact, GA4 organic reports, project context, rank and AI-visibility tracking, the keyword workspace, SERP competitors, saved reports, the lookup cache, the cost gate and workflow prompts. See `mcp/CHANGELOG.md` and ADR-0006.
- `ga4 gsc analytics run --min-position --max-position --min-impressions`: filters over the fetched top rows. JSON output gains `row_filter` and `data_through`.
- `data_through` in every `ga4 gsc` diagnostic's JSON envelope (`gsc.DataThrough`, `diagcmd.AttachDataThrough`): the last date with final Search Console data. Each diagnostic now uses one more quota unit.
- `ga4 --version`, `help` and completion stay silent; `configs/` is scaffolded only by interactive mode, never by every command.
- `ga4 gsc url-hygiene` — URLs with search impressions that should not be indexed (malformed paths, fragments, framework asset routes, query duplicates, utility pages).
- `ga4 gsc hreflang` — hreflang pair integrity and cross-language ranking; own-site HTTP probe (`internal/gsc/httpprobe`).
- `ga4 gsc opportunities --granularity page` — page-level opportunities with `top_queries` and `anonymized_share`.
- `ga4 config resolve --config <path> | --all --format json` — machine-readable property / GSC site / hreflang pairs for MCP native tools.
- Config: optional `search_console.hreflang_pairs`.
- `ga4 gsc decay` — BO-02 content decay: query/page pairs with position slip ≥ 1 and clicks down ≥ 20% between two equal, finalised windows; exit 2 on findings.

### Changed
- **Breaking:** `ga4 gsc analytics run --format json` uses snake_case keys throughout (`site_url`, `total_rows`, `rows[].keys`, `aggregates.total_clicks`, `metadata.row_limit`, `metadata.truncated`, …), matching `site_totals`, `row_filter` and `data_through`. The MCP server reads both spellings.
- `ga4 gsc analytics run`, `ga4 gsc coverage` and `ga4 gsc monitor run` print their status lines to stderr with `--format json` or `csv`, so stdout parses as-is. `ga4 gsc monitor run --format json` no longer prints the summary and quota status after the JSON.
- Releases: `ga4-manager-mcp` is published to npm by GitHub Actions (`.github/workflows/publish-npm.yml`, run by the `vX.Y.Z` tag) with npm Trusted Publishing (OIDC): no npm token, no 2FA prompt, and a provenance attestation on every version. `scripts/release-mcp.sh` still runs the checks and the personal-data scan locally, then waits for that workflow and checks npm. One-time setup on npmjs.com (package settings → Trusted publishing): GitHub Actions, owner `garbarok`, repository `ga4-manager`, workflow `publish-npm.yml`, no environment; after the first release publishes that way, set publishing access to "Require two-factor authentication and disallow tokens".
- CI on every pull request (`.github/workflows/ci.yml`): gofmt, `go mod tidy`, vet, race tests, golangci-lint, govulncheck, the MCP server's typecheck, lint, dead-code check (knip) and tests on Node 24 and 26, plus a check for home-directory paths in tracked files. A weekly job fuzzes the validators and config parser and runs mutation testing (`.github/workflows/deep-checks.yml`).
- `testdata/cli-surface.json` records every `ga4` command and flag; the MCP server's contract test checks every argument list it builds against it. Regenerate with `go test ./cmd -run TestCLISurfaceGolden -update`.
- golangci-lint enforces import boundaries between packages (depguard) and forbids reading the legacy `ga4:` config block directly.
- Go 1.27.4 (was 1.25.8) and updated modules: google.golang.org/api v0.317.0, golang.org/x/net v0.64.0, golang.org/x/text v0.45.0, charmbracelet bubbles v1.0.1 / bubbletea v1.3.11 / huh v1.0.1 / lipgloss v1.1.1, golang.org/x/vuln v1.10.0, testify v1.12.1 and their dependencies. `make lint` uses golangci-lint v2.15.0, built with the `go.mod` toolchain.

### Fixed
- The CLI accepts gcloud Application Default Credentials when `GOOGLE_APPLICATION_CREDENTIALS` is unset, like the MCP server (`internal/credentials`). It errors only when neither exists, naming both options and the `gcloud auth application-default login --scopes=…` command; the long warning is gone when ADC works. A set but missing or placeholder path is still an error, with no fallback.
- `ga4 gsc analytics run --scope generativeAi --format json` no longer prints `"Position": 0` per row or `AveragePosition`: the API returns no position for that scope. The web scope still emits them.
- INSTALL.md download links pointed to `releases/latest/download/ga4-<os>-<arch>.tar.gz`, which does not exist (HTTP 404). Archives are `ga4-manager-<version>-<os>-<arch>.tar.gz` and contain `ga4`; the quick install now resolves the latest version and verifies the checksum.
- Configs that use the `analytics:` block (instead of the legacy `ga4:` block) were rejected as soon as they declared a conversion, dimension or metric ("ga4.property_id is required"). Tier limits, `ga4 validate --verbose` and the interactive project picker also read only the legacy block, so a `tier: "360"` under `analytics:` was ignored. All of them now go through `ProjectConfig.GetPropertyID` / `GetTier`.
- Reserved parameter names (`session_id`, `user_id`, `engagement_time_msec`, …) are rejected for metrics too, not only dimensions, and every name rule now lives in `internal/validation`: config loading, preflight and the GA4 client share it. Invalid conversion, dimension and metric names fail when the config loads instead of at create time.
- Configs found by name outside the repo's working directory: `GA4M_CONFIG_DIR`, `./configs`, `configs/` next to the `ga4` binary, then `~/.config/ga4-manager/configs`. Operator configs are searched before examples, and the error lists every directory searched. Name lookups also accept a path to a YAML file.
- API errors print without the cobra usage block; typos in flags still show usage.

### Planned
- `ga4 doctor` subcommand — preflight checks for credentials, scopes, API enablement, and per-resource access
- Priority filtering (`--priority high/medium/low`)
- Incremental updates for partial updates

## [2.4.1] - 2026-06-15

### Fixed

- **`gsc audit-urls --format json` emitted a non-JSON progress line on stdout.** The "🔎 Auditing N URL(s)…" status line and the sitemap fallback warnings now go to stderr, so stdout is pure JSON and parseable by downstream consumers.

## [2.4.0] - 2026-06-15

### SEO auditing + false-positive hardening

#### Added

- **`gsc audit-urls` — live HTTP audit of indexed + sitemap URLs.** Unions the pages GSC has search impressions for with every `<loc>` in the sitemap (sitemap-index files are followed), then probes each over HTTP, following redirects manually, and classifies the outcome:
  - `ok` — terminal 2xx, no redirect
  - `redirect` — reached 2xx via redirects; trailing-slash mismatches (requested URL is not the canonical slash form) are surfaced as issues
  - `broken` — terminal status ≥ 400 (e.g. a renamed page whose old URL is still indexed but now 404s)
  - `blocked` — 401/403/429; reported but **not** treated as a failure, since these are usually CDN bot-protection/rate-limiting from a non-Google IP
  - `error` — transport failure
  Exits `2` when any broken/error URL is found. Flags: `--source` (both/sitemap/gsc), `--days`, `--min-impressions`, `--limit`, `--concurrency`, `--timeout`, `--user-agent` (defaults to Googlebot), `--format` (table/json). Catches the class of problem the Search Console API alone cannot see.
- **`gsc whoami` — authenticated identity + per-property permissions.** Reports the service-account email and GCP project, plus each accessible property's permission level and whether it allows writes. Run it first when a write command returns `403`.

#### Changed

- **Write commands now preflight permissions.** `gsc sitemaps submit`/`delete` check the property permission level before calling the API and fail with an actionable message (read-only access → how to grant Full access) instead of a bare `403`.
- **`gsc cannibalization` is language-aware.** Findings whose pages are hreflang translations of one another (distinct locales, no single locale holding ≥2 pages) are **excluded by default** as false positives; a genuine same-language pair (plus any translations) is still reported. Pass `--include-cross-language` to show the excluded findings. JSON output gains a `cross_language` field.
- **Mobile Usability is no longer reported as a failure.** Google deprecated the Mobile Usability report/API field in December 2023. `gsc inspect`/`monitor`/`health` now trust the verdict only when a real PASS/FAIL/PARTIAL is returned; the deprecated empty verdict shows as "n/a (deprecated)" and is no longer diffed as a health regression.
- **CLI flags now override config in `gsc analytics run`.** An explicitly-set `--days`/`--dimensions`/`--site` wins over the config's `search_analytics` values (previously config silently overrode the flag).
- **`gsc analytics run` paginates.** `--limit` accepts up to 100000 rows, fetched via `StartRow` pagination in 25000-row pages; the default was raised 100 → 1000.

## [2.3.1] - 2026-06-05

### Polish — small-site usability for the diagnostic family

#### Changed

- **`gsc opportunities` default `--min-potential-clicks` 0 → 1.** Suppresses 0-click rounding-error findings on small sites. Pass `--min-potential-clicks 0` to restore the previous "surface everything" behaviour. Same default change mirrored in the matching MCP arg.
- **`gsc analytics run` default `--days` 30 → 28.** Aligns with the diagnostic-command default and with GSC's standard reporting window. Pass `--days 30` explicitly to keep the old value.

#### Added

- **`gsc ctr-anomaly` sparse-data warning.** When the joined sample falls below the threshold (currently 5 pairs after the `--min-clicks-prior` filter) and zero anomalies came back, the command emits a stderr warning explaining that `0 anomalies` reflects insufficient data, with a remediation hint to widen `--days` or lower `--min-clicks-prior`. JSON output on stdout is unchanged; the warning is stderr-only so structured consumers never see it.

## [2.3.0] - 2026-06-05

### GSC Diagnostics framework: four production-grade SEO commands + shared substrate

#### Added

**Four new diagnostic commands (CLI + MCP at parity)**
- `ga4 gsc cannibalization` / `gsc_cannibalization` — detect queries where ≥2 pages on the same site each clear an impression threshold, splitting authority. Supports `--with-coverage-state` (per-page URL Inspection with severity tiering: `actionable` vs `consolidating`), `--only-actionable` (cron-friendly filter that drops in-flight migrations), `--days N` lookback, and the redirect-aware `canonical_candidate` heuristic that auto-corrects to the impression leader among non-redirect pages.
- `ga4 gsc opportunities` / `gsc_opportunities` — surface queries ranking position 5–20 whose CTR is below the peer median (position-bucket curve), ranked by `potential_clicks` — the absolute monthly clicks the page would gain at median CTR. Falls back to a published industry-baseline CTR curve when the site has too few peers in a bucket to compute its own median, so small-site Operators get useful output before they have enough traffic for per-site medians.
- `ga4 gsc ctr-anomaly` / `gsc_ctr_anomaly` — compare two consecutive windows of search analytics, surface (query, page) pairs whose position barely moved but whose CTR collapsed ≥30%. Signals snippet rot — title/meta no longer converting against the SERP. Sorted by `clicks_lost` descending.
- `ga4 gsc health` / `gsc_health` — first state-bearing command. Inspects priority URLs from config, diffs against a JSON snapshot per ADR-0005, surfaces regressions / recoveries / baselines. Silent on all-green so a weekly cron only fires when something regresses (noindex bugs, coverage-state changes, canonical mismatches, mobile-usability or rich-result failures).

**Shared framework (`internal/gsc/diagcmd`)**
- `Envelope[T]` generic for JSON output, `Render` dispatcher, `ExitCode` / `ValidateFormat` / `LoadSite` / `FailWith` helpers. The four conventions every diagnostic command honours (exit 0/1/2 semantics, `--format table|json`, silent-on-all-green, quota footer) are defined in one module rather than reimplemented per command.

**Shared renderer (`internal/render`)**
- One generic `Render[T]` function with three format adapters (table / csv / markdown). Replaces seven cmd files' worth of hand-rolled `tablewriter` + format-switch logic; the `olekukonko/tablewriter` dependency was removed from the project as a result. JSON output stays per-command because envelope shapes are command-specific (analytics has aggregates, diagnostics have results, etc.).

**State storage (`internal/gsc/state`, ADR-0005)**
- Schema-versioned JSON snapshots per `(command, gsc_site)` pair, atomic temp-file-plus-rename, typed errors (`ErrSnapshotMissing`, `ErrSchemaVersionMismatch`, `ErrInvalidKey`), `ResolveStateDir` helper, injectable `renameFn` test seam. First consumer is `gsc_health`; future state-bearing diagnostics plug in here.

**GSC client interfaces (`internal/gsc.SearchAPI`, `internal/gsc.InspectAPI`)**
- Narrow consumer-facing interfaces over `*Client`. Mirrors the `internal/ga4` adminAPI/fakeAdminAPI seam. Quota usage now travels alongside the data it cost (`SearchAnalyticsReport.QuotaUsed`) rather than via a separate state read.

**CONTEXT.md and ADRs**
- "Operator" defined as the central actor (the person running this CLI against their own properties).
- "SEO Diagnostics" section codifies the four canonical signals as strict, mutually-exclusive predicates (Decay, CTR anomaly, Opportunity, Cannibalisation).
- ADR-0005 captures the state-storage architecture decision.

#### Fixed

- **MCP swallowed stdout on exit 2.** The dispatch layer treated any non-zero exit as `CLI_EXECUTION_FAILED`, so success-with-findings (the entire point of diagnostic commands) returned only stderr. `SUCCESS_EXIT_CODES = {0, 2}` now treats exit 2 as success at the MCP layer; exit 1 and unexpected codes still route to `mapCLIError`.
- **Opaque `spawn .../ga4 ENOENT` on first MCP call after a fresh clone.** `CLIExecutor` now validates the binary at construction and throws a clear remediation hint pointing at `make build` / `go build -o ga4 .` and the `GA4_BINARY_PATH` override.
- **Cannibalisation `canonical_candidate` could point at a redirect target** for sites mid-migration (GSC still attributes impressions to the legacy URL inside its 28-day window). The field now auto-corrects to the impression leader among non-redirect pages when `--with-coverage-state` is set.

#### Changed

- Format vocabulary unified across the codebase: `table | csv | markdown`. The previously-shipped diagnostic flag value `text` is now `table`; `cmd/report.go`'s `md` alias is removed (use `markdown`).
- `gsc_cannibalization` always passes `--min-impressions` so the MCP and Go defaults can never silently diverge.
- Stale `internal/seo/webvitals.go` (190 LOC, zero consumers) deleted. BO-09 CWV monitoring remains deferred until CrUX coverage is available, and will be designed fresh when picked up.
- Removed automatic PR review (Claude + CodeRabbit). Code review responsibility moves to the maintainer plus the local `/code-review` and `/thermo-nuclear-code-quality-review` skills.

#### Tests

- Go: full suite green, including new packages `internal/gsc/diagcmd`, `internal/gsc/state`, `internal/gsc/diagnostics`, `internal/render`, plus per-command CLI test files for all four new diagnostics.
- MCP: 1432 tests pass (up from 1341 at the start of the cycle).
- `go vet ./...` clean, `make lint` clean (only pre-existing vendored `node_modules/flatted` govet warnings).

## [2.2.0] - 2026-04-25

### Diagnostic & SEO MCP tools + onboarding overhaul

#### Added

**Three new MCP tools (16 total)**
- `gsc_traffic_compare` — diff GSC search analytics between two date ranges per URL, surface biggest drops/gains. Configurable URL normalization, fetch/output limits, tail summary stats, parallel period fetch with structured `PARTIAL_FETCH_FAILED` error code, configurable sort modes, `min_clicks_a` filter.
- `ga4_consent_health` — events-based consent banner health: `consent_rate_pct`, `consent_visibility_pct`, health score from instrumented `consent_granted` / `consent_denied` events. (Consent Mode v2 dimensions are not exposed on the GA4 Data API; this tool counts custom events instead.)
- `seo_page_audit` — single-URL on-page SEO audit: title/description char + pixel-width checks, canonical severity escalation by registrable domain distance, JSON-LD `@graph` extraction, redirect chain tracing with loop/cross-domain/non-permanent flags, `meta-refresh` detection, robots.txt respect, per-host throttle, optional Core Web Vitals via PageSpeed Insights with bottleneck rate-limiting and 5-minute cache.

**Onboarding & docs**
- `scripts/setup.sh` — one-shot interactive setup: prereq check, ADC vs SA decision, scoped `gcloud` auth, quota project setup, four-API enablement, smoke tests, manual-step reminders. Idempotent and re-runnable.
- `mcp/TROUBLESHOOTING.md` — every error message you might see during setup or runtime, mapped to the exact fix.
- `mcp/PERMISSIONS.md` — expanded with ADC vs service account decision matrix and the explicit gcloud commands for each path.
- README — rewritten lean (133 lines, was 663) with 30-second quick-start at top.
- `mcp/scripts/provision-ga4-access.ts` — batch GA4 Viewer provisioning via the Admin API (covers the GSC manual-only gap with a programmatic GA4 alternative).

**Shared utilities (used across the new tools)**
- `mcp/src/utils/google-auth.ts` — JWT auth with scope-keyed in-memory token cache.
- `mcp/src/utils/cache.ts` — generic `TTLCache<V>` with lazy expiry.
- `mcp/src/utils/errors.ts` — `ToolError` + `ErrorCode` enum, standardized response shape (`success` / `warnings` / `error: { code, message, hint }`).
- `mcp/src/utils/url-normalize.ts` — pure URL normalization (`none` / `minimal` / `aggressive`) plus GSC site format flexibility (`sc-domain:`, URL-prefix, raw domain) and GA4 Property ID normalization with explicit Measurement-ID and UA-ID error hints.
- `mcp/src/utils/pixel-width.ts` — Arial-13px width estimation table for SERP truncation checks.
- `mcp/src/utils/redirect-trace.ts` — manual redirect handling with chain reporting (max 5 hops, loop detection).
- `mcp/src/utils/robots-check.ts` — robots.txt fetcher with per-origin TTL cache.

#### Changed

- `mcp/CONFIGURATION.md` — env vars unchanged; new tools reuse `GOOGLE_APPLICATION_CREDENTIALS`. Updated to list the three new tools alongside the 13 existing.
- `mcp/package.json` — version bumped to 2.2.0; added `google-auth-library`, `node-html-parser`, `robots-parser`, `tldts`, `bottleneck`.

#### Removed

- 10 per-issue `progress-*.txt` artifacts at repo root (Ralph autonomous-loop iteration memory; not permanent docs).

## [2.1.0] - 2025-12-28

### Major UX Improvements & Architecture Refactoring

#### Added

**Auto-Install System**
- First-run binary installation with sudo transparency and user consent
- Automatic binary placement in `/usr/local/bin` (user-approved)
- Shell-specific fallback instructions (Fish, Zsh, Bash) when auto-install is declined
- Smart detection: skips in dev environments (git repos) or if already installed
- Professional onboarding: download binary → run once → everything configured

**Auto-Config Creation**
- Embedded configuration templates compiled into binary (zero external dependencies)
- Automatic creation of `~/.config/ga4/configs/` directory on first run
- Three example configs: minimal, ecommerce, content site
- No manual file downloads or directory setup required

**Report Export**
- JSON export: Full structured data with all fields
- CSV export: Separate files for conversions, dimensions, metrics
- Markdown export: Human-readable formatted tables
- CLI mode: `--output` and `--format` flags for scripting
- Interactive mode: Export from report viewing menu
- Proper file handle cleanup with named returns (critical bug fix)

**Enhanced TUI**
- Complete interactive menu system built with Bubble Tea framework
- Link management: Search Console, BigQuery, Channel Groups
- Channel group operations: create, list, update, delete
- Setup wizards with real-time progress indicators
- Consistent styling across all interactive components
- Improved navigation and user feedback

**Configuration Validation**
- Implemented `ga4 validate` command for pre-flight checks
- Validates YAML syntax, property IDs, event names, parameter names
- Checks for reserved prefixes (google_, ga_, firebase_)
- Provides actionable error messages with line numbers

#### Changed

**SOLID Architecture Refactoring**
- Split 500+ line `cmd/interactive.go` into 7 focused handlers:
  - `handler_setup.go` - Setup operations (39 lines)
  - `handler_report.go` - Report viewing and export (98 lines)
  - `handler_cleanup.go` - Cleanup operations (44 lines)
  - `handler_link.go` - External service links (291 lines)
  - `handler_export.go` - Export functionality (70 lines)
  - `handler_validate.go` - Config validation (39 lines)
- Each handler follows Single Responsibility Principle
- Improved testability and maintainability
- Clearer separation of concerns

**Enhanced Error Handling**
- Fixed critical CSV resource leak (named return for proper error handling)
- Fixed path traversal panic risk (bounds check + filepath.Join)
- Better error context throughout codebase

#### Fixed

**Critical Security Issues**
- **CSV Resource Leak** (cmd/export.go:246-256): Used named return to ensure file.Close() error is properly handled
- **Path Traversal Panic** (cmd/init.go:89-96): Added bounds checking and proper path joining to prevent panic on empty credential paths

**Code Quality**
- All errcheck warnings resolved
- All staticcheck issues fixed
- All govet warnings addressed
- Zero linter issues

#### Testing

**New Test Suite**
- `cmd/export_test.go` with 5 test functions and 15+ test cases:
  - TestExportToJSON (valid data, empty data)
  - TestExportToCSV (valid data, empty conversions)
  - TestExportToMarkdown (valid data)
  - TestWriteCSV (conversion/dimension/metric data)
  - TestWriteCSV_VerifyFileClose (resource cleanup verification)
- All 100+ tests passing across entire codebase
- Cross-platform CI validation (macOS, Linux, Windows)

#### Documentation

**New Documentation**
- `docs/REFACTORING_INTERACTIVE.md` - Architecture decisions and patterns
- `cmd/configs/README.md` - Configuration guide with examples
- Updated README.md with auto-install and export features
- Updated .goreleaser.yaml with new release workflow

#### Impact

**User Experience**
- Onboarding reduced from 7+ manual steps to 2 commands
- Zero breaking changes - fully backward compatible
- Professional first-run experience with clear guidance
- Export capabilities for reporting and analysis

**Developer Experience**
- Easier to add new interactive features
- Clear separation of concerns for maintainability
- Comprehensive test coverage for new functionality
- Better code organization following SOLID principles

#### Files Changed
- **Added**: 18 new files (+3,769 lines)
- **Modified**: 8 files (-17 lines)
- **Total**: 25 files changed

#### CI/CD Status
✅ All checks passing:
- Build, Lint, Tests (macOS/Linux/Windows)
- Security scans (Trivy, gosec, vulnerability checks)
- CodeRabbit AI review: APPROVED

### Commits
- `bd3ea9c` - feat: Auto-install, export reports, and refactor interactive mode (#17)

## [1.1.0] - 2025-11-22

### Infrastructure & Tooling Improvements

#### Added
- **CI/CD Pipeline**: Comprehensive GitHub Actions workflows for automated testing, security scanning, and releases
- **Multi-Platform Testing**: Automated testing on Linux, macOS, and Windows
- **Security Scanning**: Weekly automated vulnerability scanning (govulncheck, gosec, trivy)
- **GoReleaser Integration**: Automated multi-platform binary releases
- **golangci-lint v2.6.2**: Code quality enforcement with golangci-lint-action v7

#### Changed
- **Go 1.25 Required**: Updated from Go 1.24 (which didn't exist) to Go 1.25
- **Dependencies Updated**:
  - `github.com/fatih/color` v1.16.0 → v1.18.0
  - `github.com/spf13/cobra` v1.8.0 → v1.9.1
  - `google.golang.org/api` v0.155.0 → v0.223.0
  - Added 200+ transitive dependencies from golangci-lint tooling

#### Fixed
- **Windows CI Tests**: Added `shell: bash` to fix PowerShell argument parsing issues
- **Race Detector**: Disabled on Windows (CGO limitations)
- **Lint Action**: Updated to golangci-lint-action v7 for v2.x linter support

#### CI/CD Features
- Test matrix: Go 1.25 on ubuntu-latest, macos-latest, windows-latest
- Security: Weekly automated scans for vulnerabilities
- Release: Automated multi-platform binary building with GoReleaser
- Lint: golangci-lint v2.6.2 with comprehensive checks

#### Notes
- **No functional changes** to CLI tool - same features as v1.0.0
- All changes are infrastructure and build improvements
- Binary functionality identical to v1.0.0
- Improved code quality and release automation

### Commits
- `fed29b0` - feat(ci): add comprehensive CI/CD pipeline with Go 1.25 support

## [1.0.0] - 2025-11-22

### Added
- **Release Automation**: GitHub Actions workflow for automated multi-platform binary building
- **Version Support**: Version injection via ldflags, accessible via `--version` flag
- **Code Quality**: golangci-lint integration with comprehensive linting rules
- **Production Features**: Rate limiting, structured logging, input validation, timeout configuration
- **Dry-Run Mode**: Preview changes before applying with `--dry-run` flag
- **Configuration Profiles**: Default, Production, and Development client configurations
- **YAML Configuration**: Support for external YAML configuration files via `--config` flag
- **Cleanup Command**: Remove unused conversions and dimensions with confirmation prompts
- **Link Command**: Manage external service integrations (Search Console, BigQuery, Channel Groups)
- **Data Retention**: Configure GA4 data retention settings
- **Enhanced Measurement**: Configure auto-tracking features (page views, scrolls, clicks, etc.)
- **Audience Documentation**: Comprehensive audience setup guides (API cannot create audiences)

### Fixed
- **BigQuery API Types**: Removed non-existent `Dataset` field from `BigQueryLink` struct
- **Channel Groups API**: Fixed filter types (`InListFilter`, `StringFilter`, `FilterExpressions`)
- **Link Command**: Replaced non-existent `config.GetProject()` with proper switch statement
- **Error Handling**: Fixed all unchecked error returns from color print functions
- **Boolean Comparisons**: Simplified `group.SystemDefined == true` to `group.SystemDefined`
- **Code Quality**: Fixed unnecessary `fmt.Sprintf` usage and capitalized error strings

### Changed
- Updated all error messages to include full context (operation name, property ID, resource names)
- Enhanced logging with structured key-value pairs for better observability
- Improved validation error messages with detailed explanations

### Build & Release
- Multi-platform binaries: Linux (amd64, arm64), macOS (Intel, Apple Silicon), Windows (amd64)
- Automated binary compression (.tar.gz for Unix, .zip for Windows)
- Auto-generated release notes from commits
- Parallel builds for faster release creation (~1 minute total)
- Version injection from git tags

### Documentation
- Comprehensive README.md with feature overview and quick start
- INSTALL.md with detailed installation instructions for all platforms
- SECURITY.md with security best practices
- CLAUDE.md with development documentation and AI guidance
- configs/examples/README.md with YAML configuration guide

### Supported Platforms
- macOS (Apple Silicon arm64)
- macOS (Intel amd64)
- Linux (x86_64 amd64)
- Linux (ARM64)
- Windows (x86_64 amd64)

### Commits
- `acb6f25` - feat: improve credential setup UX for binary downloads
- `4b9274f` - docs: add comprehensive installation guide
- `b9c913b` - feat: production-ready release with security, tests, and docs
- `48580c6` - docs: Document release workflow in CLAUDE.md

### Known Limitations
- **Audiences**: Cannot be created via API (complex filter logic), must be configured manually in GA4 UI
- **Search Console Links**: GA4 Admin API does not support programmatic creation, manual setup required
- **BigQuery Links**: Partially supported - can list/retrieve but cannot create/delete via API
- **Archived Dimensions/Metrics**: Parameter names are permanently reserved in GA4 even after archiving

## [0.9.0] - 2025-11-21 (Pre-release)

### Added
- Initial CLI implementation with Cobra framework
- GA4 Admin API integration for conversions, dimensions, and metrics
- Basic setup and report commands
- Hardcoded project configurations for initial development
- Core Web Vitals dimension support
- Custom metrics and calculated metrics support

### Technical Foundation
- Go 1.21+ requirement
- Google Analytics Admin API v1alpha client
- Color-coded terminal output
- Table-formatted configuration reports
- Environment variable support (.env file loading)

## Version History Summary

- **v1.1.0** (2025-11-22): Infrastructure & tooling improvements - CI/CD pipeline, Go 1.25 support, multi-platform testing, security scanning
- **v1.0.0** (2025-11-22): First public release with production features, multi-platform binaries, and comprehensive documentation
- **v0.9.0** (2025-11-21): Pre-release development version

---

## Release Notes Format

### Version Header
- Version number follows [Semantic Versioning](https://semver.org/)
- Release date in ISO format (YYYY-MM-DD)

### Sections
- **Added**: New features
- **Changed**: Changes in existing functionality
- **Deprecated**: Soon-to-be removed features
- **Removed**: Removed features
- **Fixed**: Bug fixes
- **Security**: Security improvements

### Links
- [Unreleased]: https://github.com/garbarok/ga4-manager/compare/v2.2.0...HEAD
- [2.2.0]: https://github.com/garbarok/ga4-manager/compare/v2.1.0...v2.2.0
- [2.1.0]: https://github.com/garbarok/ga4-manager/compare/v2.0.0...v2.1.0
- [1.1.0]: https://github.com/garbarok/ga4-manager/compare/v1.0.0...v1.1.0
- [1.0.0]: https://github.com/garbarok/ga4-manager/releases/tag/v1.0.0
