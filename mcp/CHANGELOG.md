# Changelog

All notable changes to the GA4 Manager MCP Server will be documented in this file.

The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.0.0/),
and this project adheres to [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

## [Unreleased]

### Changed

- **Breaking:** requires Node.js 26 or later (`engines.node` and the MCPB manifest runtime were `>=18.0.0`). Node 24 and earlier are no longer supported or tested; CI and the npm publish job run on Node 26.
- dev: fast-check 5.0.1; the property tests await `fc.assert`, which now returns a promise.
- dev: TypeScript 7.1.2 compiles the package, installed as `@typescript/native`. `typescript` is now an alias of `@typescript/typescript6` 6.0.2, because typescript-eslint and Stryker need the TypeScript 6 API.

### Security

- `node-html-parser` 9.0.20, which moves to `css-select` 7 and a patched `domutils` (4.1). It fixes the domutils advisories for excessive CPU use and stack overflows on deeply nested documents, reachable from the page crawler.

## [5.2.5] - 2026-12-31

### Security

- The bundled `ga4` CLI and the release binaries are built with Go 1.27.5, which fixes four standard library vulnerabilities reachable from the CLI: GO-2026-7052 and GO-2026-7051 (excessive CPU in `net/http`), GO-2026-7049 (HTTP/2 connections through an HTTPS proxy pooled under the target's authority) and GO-2026-7038 (excessive memory when decoding JSON).

### Changed

- `robots-parser` 3.1.2: robots.txt checks in the site audit and crawler follow RFC 9309 more closely (non-standard directives such as `crawl-delay` no longer end a group, URL-encoded paths match, `/robots.txt` is always allowed) and match in linear time.
- `@modelcontextprotocol/sdk` 1.32.2, `node-html-parser` 9.0.7 and `tldts` 7.6.4 (updated Public Suffix List).

## [5.2.4] - 2026-12-09

### Changed

- The bundled `ga4` CLI prints `gsc analytics`, `gsc coverage` and `gsc monitor` status lines to stderr in JSON and CSV mode and writes the analytics JSON with snake_case keys. `gsc_analytics_run` reads both key spellings; its output is unchanged.

## [5.2.3] - 2026-12-09

### Added

- `gsc_analytics_run` returns `metadata.truncated` and `site_totals` (the query totals from one extra request, before row filters) when the rows reach `limit`. `aggregates` still sum the returned rows.

### Fixed

- `gsc_analytics_run` without `limit` returned up to 1000 rows (the CLI default) instead of the documented 100, and without `days` queried 28 days instead of 30: it now always passes `--limit` and `--days`. `gsc_index_coverage` passes `--days`, `--state` and `--top-issues` explicitly as well.
- `gsc_analytics_run` rejects `scope: generativeAi` with a `search_type` other than `web`, `webMultimodal` or `discover` as `INVALID_INPUT`, instead of failing in the CLI as `CLI_FAILED`.

### Changed

- Published from GitHub Actions with npm Trusted Publishing: each version on npm carries a provenance attestation linking it to its tag and workflow run.

## [5.2.2] - 2026-12-09

### Fixed

- The GSC diagnostic tools (`gsc_cannibalization`, `gsc_ctr_anomaly`, `gsc_decay`, `gsc_health`, `gsc_hreflang`, `gsc_opportunities`, `gsc_url_hygiene`) report output from the `ga4` binary that is not the expected JSON as a `CLI_FAILED` error naming the command and quoting the output, instead of an `UPSTREAM_5XX` "Unexpected end of JSON input".
- `scripts/provision-ga4-access.ts` failed to start: `google-auth-library` is now a dev dependency.
- `gsc_analytics_run` with `scope: generativeAi` omits `position` from rows and `average_position` from aggregates instead of reporting 0 (`metadata.position_omitted` stays).

### Removed

- Dead code: the unused `OutputParser` (`src/cli/parser.ts`), `mapCLIError` (replaced by `cliFailure`), and the `csv-parse` dependency only the parser used.

### Changed

- TypeScript checks with `noUncheckedIndexedAccess`, `noImplicitOverride` and `noFallthroughCasesInSwitch`.
- New tests: a contract test of every argument list against the `ga4` command surface (`src/cli/contract.test.ts`), property-based tests with fast-check (`src/properties.test.ts`), and Stryker mutation testing of the write gate, dispatch, error and cost-gate modules (`pnpm run mutation`, fails below a 95% score). `knip` (`pnpm run knip`) fails on unused exports, files and dependencies, and runs before publishing.

## [5.2.1] - 2026-12-09

### Changed

- No MCP server changes. Released with `ga4` 5.2.1, which adds `ga4 update`: it updates the `ga4` binary the MCP server calls and reports the latest `ga4-manager-mcp` on npm.

## [5.2.0] - 2026-12-09

### Added

- `gsc_analytics_run` takes `scope` (`overall` or `generativeAi`) and `search_type`. `generativeAi` limits clicks, impressions and CTR to AI Overviews, AI Mode and Discover generative AI; `metadata.position_omitted` is true because the API returns no position. `site` accepts platform properties (`sc-creator-profile:…`).

## [5.1.0] - 2026-11-18

### Added

- **Cloud sessions.** `GA4_CREDENTIALS_B64` takes a base64 Google credential JSON, for sessions and CI with no key file. The server and `ga4m` write it to a private temp file at startup; a readable `GOOGLE_APPLICATION_CREDENTIALS` still wins. `scripts/cloud-setup.sh` installs the `ga4` binary (verified release download, or `go install` at the release commit) and the npm package from a cloud environment's setup script. See `CLOUD.md`.

### Fixed

- CONFIGURATION.md named the config directory variable `GA4_CONFIG_DIR`. The server reads `GA4M_CONFIG_DIR`. It also now documents `GA4M_STATE_DIR`, which keeps a site's state in one place when one server works across several repos.

## [5.0.1] - 2026-11-18

### Changed

- **Dependencies only resolve to releases older than 30 days.** `pnpm-workspace.yaml` sets `minimumReleaseAge: 43200`, and the ranges in `package.json` drop to the newest versions past that window:
  - runtime: `@modelcontextprotocol/sdk` ^1.32.1, `node-html-parser` ^9.0.5, `tldts` ^7.4.18;
  - dev: `@types/node` ^26.6.5, `@typescript-eslint/*` ^8.72.0, `eslint` ^10.13.0, `globals` ^17.13.0, `vitest` ^5.0.5.
- `pnpm-lock.yaml` and `package-lock.json` were regenerated and resolve to the same versions. Before, `pnpm deploy` in `scripts/build-mcpb.sh` failed with `ERR_PNPM_MINIMUM_RELEASE_AGE_VIOLATION`.

### Security

- `minimumReleaseAgeExclude` lets four transitive dependencies of the MCP SDK through at their first patched release, because every fix is less than 30 days old: `body-parser@2.4.0`, `fast-uri@3.1.9`, `hono@4.13.16` and `@hono/node-server@2.1.6`. `pnpm audit --prod` is clean. Remove the exclusions once those versions are 30 days old.

## [5.0.0] - 2026-11-18

OpenSEO parity: everything an agent-driven SEO workflow needs from a hosted SEO tool, as local tools. Every tool is also a `ga4m` command.

### Added

- **`server_info`** reports:
  - the server and `ga4` CLI versions and the tool count;
  - every tool group as enabled, degraded or disabled, with the reason (missing `DATAFORSEO_*`, no binary, scope not granted, read-only mode);
  - the state dir, cache status, spending caps and the update path for Desktop, npx and npm.
- **`ga4m` CLI** (new npm bin): every registered tool runs from the terminal through the same dispatcher as the MCP server.
  - Commands: `ga4m list`, `ga4m help <tool>`, `ga4m <tool> --flag value | --input JSON`.
  - See ADR-0006.
- **Site crawl audit** (`site_audit_run`, `site_audit_status`, `site_audit_issues`, `site_audit_pages`, `site_audit_lighthouse`, `site_audit_list`, `site_audit_delete`):
  - A same-origin, robots.txt-aware background crawler with page and time budgets, robots-style `exclude_paths`, 429 backoff (throttled URLs reported as `rate_limited`, not broken) and optional JS rendering.
  - 30 site-wide issue types, each with a severity and `how_to_fix`.
  - Lighthouse on up to 10 representative pages, mobile and desktop: scores, LCP/CLS/INP/TTFB and top savings with resources.
  - Results are persisted per audit and pollable.
- **`page_opportunities`**: Search Console pages ranking 4–20 joined with GA4 organic landing-page outcomes.
  - Score: round(100 × (0.5 demand + 0.3 business value + 0.2 reachability)). Business value is the key-event rate, falling back to engagement rate, smoothed for small samples.
  - Unmatched pages stay visible.
  - Reports coverage, plus warnings for an empty GA4, differing time zones and several hosts.
- **`gsc_change_impact`**: clicks, impressions, CTR and position over equal windows before and after each change or GA4 annotation.
  - The change day is skipped and the after window ends at `data_through`.
  - Verdict too_early / improved / worse / flat, with the thresholds shown.
- **GA4 organic reports**: `ga4_organic_overview` (previous-period comparison, daily/weekly trend), `ga4_organic_landing_pages`, `ga4_key_events`, `ga4_traffic_acquisition`, `ga4_audience`, `ga4_site_search`, `ga4_ecommerce`, and `ga4_measurement_health`, which explains empty results.
- **Project context**: `project_context_get` / `project_context_update` store, per site:
  - brand, prose sections and competitors;
  - key pages with roles;
  - a dated research log of paid lookups.

  Updates are add/upsert/remove patch operations, applied all or nothing.
- **Rank tracker with history** (`rank_tracker_*`):
  - Keyword sets per site, market and device, with pinned keywords.
  - A free estimate, and gated runs that store positions, ranking URLs, SERP features and AI Overview citations.
  - History over time. Scheduling stays in cron.
- **AI visibility tracking** (`ai_visibility_*`):
  - prompt research and deterministic prompt generation;
  - saved prompt sets;
  - cost-gated runs across ChatGPT, Gemini, Google AI Overviews / AI Mode, Claude, Perplexity and the OpenAI/Gemini APIs;
  - mentions, citations and competitor appearances;
  - trend, top cited sources, single answers and CSV/JSON export.
- **Keyword workspace and SERP competitors**:
  - `keywords_save` / `keywords_list` / `keywords_remove` (tagged lists per site);
  - `keyword_suggestions` (free GSC striking-distance queries, plus optional paid ideas);
  - `serp_competitors`, `domain_overview`, and `serp_locations` (free).
- **Saved reports**: `report_save`, `report_list`, `report_get`, `report_delete` and report templates (`report_template_*`, with a built-in `monthly_seo_checkin`).
  - Each report is a self-contained, script-free HTML file per site.
  - Untrusted text is escaped.
- **Lookup cache**: DataForSEO responses are cached per site and parameters: 6 h for SERPs, 24 h for Labs data, 7 days for AI answers. Results report `cache.hits`. `refresh_cache`, `GA4M_CACHE=off` and `GA4M_CACHE_TTL_HOURS` control it.
- **Cost gate** on every new paid tool: an estimate from DataForSEO's live price list (SERP depth billed per 10 results; measured surcharges for async AI Overview, AI Mode and LLM tokens). It refuses above `max_cost_usd` or the balance. `estimate_only` spends nothing.
- **Research log**: billed DataForSEO lookups from any tool, old ones included, are appended to the site's project context automatically.
- **Workflow prompts**: `project_setup`, `seo_audit`, `keyword_research`, `keyword_clustering`, `competitor_analysis`, `competitive_landscape`, `ai_visibility_audit`, `monthly_report`.
- **`gsc_analytics_run`**: `min_position`, `max_position` and `min_impressions` filters, applied over the fetched top rows, with a `row_filter` report.
- **`data_through`** on every Search Console performance result: the last date with final data.
- `pnpm manifest:sync` regenerates the `.mcpb` tool list from the registry. A test keeps the root README tool table equal to the registry.

### Fixed (found by a full test run against a live site)

- **Wrapped Google results:** Google serves many organic results and AI Overview references as `google.com/goto?url=…` redirects.
  - `keyword_serp_snapshot` listed `google.com` for every such result. `keyword_rank_check` could report a false "not found". The rank tracker stored the redirect as the ranking URL and listed `google.com` as a competitor. AI-visibility sources collapsed into "(unnamed source)".
  - The new `utils/serp-host.ts` recovers the real host from the breadcrumb, `displayed_link`, `domain` or site name. Wrapped results return `url: null` plus an approximate `url_hint`. AI references with only a name map to known platforms or stay visible by name, and `unattributed_citations` counts the rest.
- **Timeouts:** live SERP and AI calls now wait 120 s (was 30 s). A request that still times out is logged as possibly billed (`note`), instead of vanishing from the research log and the spending cap.
- **One error shape:** tools backed by the `ga4` CLI now report a Google 403/404/429 as `AUTH_DENIED` / `NOT_FOUND` / `QUOTA_EXCEEDED` in the same `{success:false, error:{code, message, hint}}` shape as native tools. Log lines and cobra usage text are stripped. Commands that exit 0 but print a failure, unknown tools and invalid input use the same shape.
- **`gsc_change_impact`** reports a site the credential cannot read as `AUTH_DENIED`, not as a server error.
- **`site_growth_brief`** data gaps show the real cause instead of a Go log line.
- **`server_info`** takes `site`, `property_id` or `config` and checks that the credential can actually read them. Scopes alone did not prove it. Each denied resource comes with the exact grant to add.
- **Dry runs:** `dry_run: true` previews of destructive tools (`ga4_setup`, `ga4_cleanup`) pass the destructive gate. The gate reads validated input, so a `dry_run` a tool does not define cannot unlock it.
- **Site crawl:** robots-blocked URLs no longer use the page budget. Lighthouse picks pages by section after the locale (`/es/blog` vs `/es/guias`) instead of one page per language.
- **`ai_visibility_prompts_generate`** writes prompts in Spanish, German or French (`language_code`, or the tracker's language) instead of mixing English templates with local topics.
- **`ai_visibility_research`** scores questions against the seed keyword. Loosely matched ones go to `low_relevance` and are not suggested.
- **`serp_competitors`** flags platforms (YouTube, Facebook, Wikipedia, app stores…) and no longer suggests them as competitors.
- **Saved reports** render nested lists in table cells as short readable lists instead of raw JSON.

### Changed

- **Dependencies updated:**
  - @modelcontextprotocol/sdk 1.32.2, zod 4.6.7, tldts 7.5.4;
  - csv-parse 7 and node-html-parser 9 (majors; same behaviour, all tests pass);
  - dev: vitest 5, eslint 10.15, typescript-eslint 8.73, @types/node 26.
  - TypeScript stays on 6.0.3: typescript-eslint does not support TypeScript 7 yet.
  - Transitive dependencies of the MCP SDK (express, hono, body-parser, qs…) refreshed: `npm audit --omit=dev` and `pnpm audit --prod` report no known vulnerabilities.
- Search Console diagnostics use one more quota unit per run, for the `data_through` lookup.
- MCP tool calls go through a shared dispatcher (`src/dispatch.ts`). Results of paid tools gain `research_log`, and `cache` when a lookup was served from cache.

### Fixed

- The `gsc_traffic_compare` result now says how fresh the data is (`data_through`), so lag is not read as a drop.

## [4.1.2] - 2026-10-29

### Fixed

- **`ga4` no longer scaffolds `configs/` or prints a welcome banner on every run.** Any command, `--version` included, created `configs/` in the working directory and wrote the banner to stdout, which corrupts the JSON CLI-backed MCP tools parse when they run from a folder without `configs/`. Only interactive mode scaffolds now, and `--version`, `help` and completion skip the credentials warning.

## [4.1.1] - 2026-10-29

### Fixed

- **The server no longer crashes at startup without the `ga4` binary.** An npm install (`npx ga4-manager-mcp`) has no binary, so 4.0.0 and 4.1.0 exited before listing any tool. The binary is now checked per CLI call: native tools work without it, and CLI-backed tools return an error saying where to download it or how to set `GA4_BINARY_PATH`.

## [4.1.0] - 2026-10-29

### Added

- **Session spending cap for paid APIs.** `GA4M_MAX_SPEND_USD` (default $5 of DataForSEO billing) and `GA4M_MAX_PAID_CALLS` (default 300 calls across DataForSEO, ValueSERP and Cloudflare Browser Rendering) refuse further paid calls with `QUOTA_EXCEEDED` until the server restarts; `off` disables either. Bounds what a looping or prompt-injected agent can spend. `dataforseo_balance` stays available and now reports the session totals.

## [4.0.0] - 2026-10-29

### Breaking

- **Destructive tools are refused by default.** `ga4_setup`, `ga4_cleanup`, `ga4_link_remove` and `gsc_sitemaps_delete` now return an error unless the server runs with `GA4M_ALLOW_DESTRUCTIVE=1` (in the `.mcpb` extension: "Allow destructive tools"). Add it to your MCP server `env` to keep the 3.x behaviour.

### Added

- **Published on npm** as `ga4-manager-mcp`: `npx -y ga4-manager-mcp` starts the server (CLI-backed tools still need the `ga4` binary on PATH or `GA4_BINARY_PATH`).
- **MCP prompts** — `daily_briefing` (alerts only, silent when all green), `weekly_review` (week-over-week, decay, CTR, cannibalisation, indexing; ends in exactly one decision and measures last weeks' annotated decisions) and `core_update_check` (Google's wait-a-week, before/after rollout comparison with a no-action/review/act verdict).
- **`indexnow_submit`** — notify Bing, Yandex, Seznam, Naver, Yep and other IndexNow engines of changed URLs (not Google). Verifies the hosted key file first; `dry_run` defaults to true. Key via `INDEXNOW_KEY` or per call.
- **`ga4_annotations`** — list and create GA4 reporting annotations (Admin API v1alpha) to log SEO decisions; create needs the `analytics.edit` scope.
- **`gsc_decay`** (and `ga4 gsc decay` in the CLI) — BO-02: query/page pairs whose position slipped and clicks fell between two equal windows anchored on finalised GSC data.
- **`dataforseo_request`** — gated escape hatch to any DataForSEO v3 live/GET endpoint, with bounded output and cost; refused unless `DATAFORSEO_ALLOW_RAW=1`.
- **`seo_page_audit` field data** — `field_data` / `field_history_weeks` return CrUX p75 LCP, INP and CLS with good/needs-improvement/poor ratings, URL with origin fallback, up to 40 weekly periods. Key via `CRUX_API_KEY`, falling back to `PSI_API_KEY`.
- **`gsc_traffic_compare` before/after mode** — `around: { date, window_days, gap_days }` builds equal windows around a change date and `pages` scopes the comparison, returning a `before_after` block (pair it with `ga4_annotations`).
- **`seo_audit_batch`** — `include`/`exclude` regex filters, `discover.siteone` to crawl a site with SiteOne Crawler (external binary, `SITEONE_CRAWLER_PATH`, `SITEONE_CRAWL_TIMEOUT_MS`) and report broken links and redirects, and redirect-loop detection.
- **`GA4M_READ_ONLY=1`** refuses every tool that is not read-only.

## [3.4.0] - 2026-10-06

### Added

- **DataForSEO growth tools** — `llm_mentions` (does Google AI / ChatGPT cite a domain for given queries, and who it cites instead), `keyword_gap` (keywords a competitor ranks for and you don't), `ranked_keywords` (any domain's ranking keywords), `keyword_ideas` (ideas with keyword difficulty and search intent), `google_trends` (interest over time for up to 5 terms, with trend and peak), `backlinks_overview` (domain rank / backlinks / referring domains side by side), `link_gap` (domains linking to competitors but not you) and `dataforseo_balance` (free balance check).
- **`cost_usd` on every DataForSEO result** — including `keyword_volume` and `keyword_serp_snapshot` — so spend per call is visible. List tools default to 100 rows, max 1000.
- **`render_js` option on `seo_page_audit`/`seo_audit_batch`** — fetches the post-JavaScript DOM via Cloudflare Browser Rendering instead of a plain HTTP fetch, for auditing JS-rendered/SPA pages where a plain fetch misses content Google's own renderer sees. Needs `CF_ACCOUNT_ID`/`CF_API_TOKEN` (or per-call `cf_account_id`/`cf_api_token`); skips redirect-chain/status-code capture in this mode.
- **`keyword_volume`** — search volume, CPC and competition for a list of keywords, via DataForSEO (needs `DATAFORSEO_USERNAME`/`DATAFORSEO_PASSWORD`).
- **`keyword_serp_snapshot`** — ranked organic results for a keyword, via DataForSEO, for content-gap/competitive research.
- **`keyword_rank_check`** — a domain's live Google rank for a keyword today, via ValueSERP (needs `VALUESERP_API_KEY`); distinct from GSC's impression-weighted historical average position already in `site_growth_brief`.
- **`keyword_rank_check` AI Overview fallback (`check_ai_overview`, default true)** — when a domain misses classic organic results and Google shows an AI Overview for the query, checks whether the domain is cited there instead. A page can be exactly what Google surfaces for a query — and what GSC credits with a position — while being invisible to organic-only rank checks once an AI Overview has taken over the SERP. Costs one extra ValueSERP credit, only when the fallback actually triggers.

### Fixed

- **`gsc_health` no longer times out over MCP.** Priority URLs are inspected 5 at a time instead of serially (38 URLs: ~4.5 min → 54 s on a real site), the quota tracker is mutex-guarded for concurrent inspections, and CLI-backed tools can now override the executor's 30 s default (`gsc_health` uses 300 s).
- **`gsc_health` no longer reports a page as a regression just because Google gained a canonical for it.** Going from no canonical to one is what indexing looks like; it made a "Discovered" → indexed page show up as a regression. A canonical that moves from one URL to another is still a regression.

## [3.3.0] - 2026-09-27

### Added

- **`site_growth_brief`** — one compact brief per site (≤ ~4 KB) for writing SEO / monetization plans: GSC + GA4 traffic + AdSense-in-GA4 revenue KPIs with period-over-period deltas, top pages joined across sources and ranked by revenue, the top 10 diagnostic findings ranked by estimated clicks, and `data_gaps` for any source that was missing or failed. `config` for one site or `all: true` for every `configs/*.yaml`.
- **`ga4_traffic_report`** — GA4 Data API report by page / landing page / channel / source / country / device / date with sessions, engagement, page views and, when AdSense is linked to GA4, ad revenue, ad impressions, ad clicks and `revenue_per_1k_sessions`. Warns `ad_revenue_unavailable` when nothing is attributed.
- **`gsc_url_hygiene`** — URLs earning impressions that should not be indexed: `malformed_path`, `fragment`, `asset_route`, `query_duplicate`, `utility_page` (info), each with a one-line fix.
- **`gsc_hreflang`** — hreflang pair integrity (`missing_return_link`, `missing_self_reference`, `wrong_target`, `missing_x_default`) and `cross_language_ranking` detection. Pairs from `search_console.hreflang_pairs` or discovered from the site's own annotations.
- **`gsc_opportunities` `granularity: "page"`** — ranks whole pages, with `top_queries` and `anonymized_share`. Catches high-impression pages whose traffic is spread over anonymized long-tail queries; the expected CTR is floored at the industry baseline so weak neighbouring pages cannot hide an opportunity.
- **`adsense_report` `order_by`** — sort by any requested metric/dimension (`"-ESTIMATED_EARNINGS"`) before `limit`, for top-N breakdowns.

### Changed

- **BREAKING (never-working values only): `adsense_report` `date_range` no longer accepts `LAST_MONTH`, `LAST_3_MONTHS`, `LAST_6_MONTHS`, `LAST_12_MONTHS`, `LAST_YEAR`.** The AdSense v2 API rejects each with HTTP 400; the tool now returns `INVALID_INPUT` locally with a hint to use `CUSTOM` + `start_date`/`end_date`.

### Fixed

- AdSense and GA4 Data API HTTP 4xx errors (other than auth / not found / quota) were reported as `UPSTREAM_5XX`; they are now `INVALID_INPUT` with the upstream message. `ga4_consent_health` shares the new GA4 Data client and gets the same fix.

## [3.2.1] - 2026-07-16

### Fixed

- **Bundled `ga4` binary: `setup` no longer reports ✓/"Created" for resources rejected with 409 ALREADY_EXISTS.** GA4 display names are unique across custom dimensions AND metrics combined; a colliding create now surfaces as `○ <name> (conflict: already exists, skipping)` and counts as Skipped. Preflight additionally fails when a config reuses a display_name across the dimensions+metrics sections, and display names are validated against GA4's charset (letters, digits, underscores, spaces).

## [3.2.0] - 2026-06-26

### Added

- **AdSense publisher reporting tools.** Two read-only tools backed by the [AdSense Management API v2](https://developers.google.com/adsense/management/reference/rest), answering "how much do the ads *on my own site* earn" (publisher side — the opposite of the advertiser-side Google Ads API):
  - **`adsense_accounts_list`** — lists the AdSense accounts the authenticated identity can access; returns each account `name` (`accounts/pub-XXXXXXXXXXXXXXXX`) to use with the report tool.
  - **`adsense_report`** — generates an earnings report for one account (default: last 7 days; `ESTIMATED_EARNINGS`, `PAGE_VIEWS`, `IMPRESSIONS`, `CLICKS`, `IMPRESSIONS_RPM` by `DATE`), with `CUSTOM` date windows and arbitrary metric/dimension selection. Rows are returned as `header → value` maps plus totals.
- No developer token or Manager account is required (unlike Google Ads). Auth reuses the existing `getGoogleAuthHeaders` credential resolution with the new `https://www.googleapis.com/auth/adsense.readonly` scope; a new `utils/adsense-client.ts` handles REST + structured error mapping, mirroring the GSC native tools. See [PERMISSIONS.md → AdSense](PERMISSIONS.md#adsense) (use ADC user credentials — a service-account key cannot read a personal AdSense account).

## [3.1.0] - 2026-06-24

### Added

- **MCPB bundle packaging.** `npm run pack:mcpb` builds a self-contained `.mcpb` (compiled server + production `node_modules` staged via `pnpm deploy`, plus a prebuilt per-platform `ga4` binary) that installs in Claude Desktop without Node or Go. Credentials are supplied per-install through `manifest.json` `user_config` — no secrets are baked into the bundle. Pass a target to cross-compile, e.g. `npm run pack:mcpb linux/amd64`.

### Fixed

- **`gsc_analytics_run` and `gsc_index_coverage` now return their per-row arrays.** Both omitted `--format json` when calling the CLI (whose default format is `table`), so the table parser ran and silently dropped `rows[]` / `pages_sample[]`, leaving only aggregates regardless of the requested format. They now always request JSON, and JSON detection tolerates the CLI's status-line preamble.
- **`seo_page_audit` treats an empty `PSI_API_KEY` as unset.** The MCPB manifest always sets the env var, so an unconfigured key arrived as `""`; it no longer disables Core Web Vitals.
- **Test suite excludes `build/` and `dist-mcpb/`** so the staged bundle's vendored `*.test.ts` files (e.g. zod's) are not picked up.

### Changed

- **Removed the no-op `format` parameter** from `gsc_analytics_run` and `gsc_index_coverage`. These MCP tools always return structured JSON; the parameter never changed the result. Unknown keys are ignored, so callers still passing `format` are unaffected.

## [3.0.0] - 2026-06-24

### Changed

- **BREAKING: `ga4_link` is split into `ga4_link_list`, `ga4_link_create`, and `ga4_link_remove`.** A single tool may not mix safe (read) and unsafe (write/delete) operations under the Claude connector directory review rules. The old `list` / `unlink` flags are gone: list links with `ga4_link_list`, create with `ga4_link_create` (`service` now required), and unlink with `ga4_link_remove` (`service` is `bigquery` | `channels`). All three call the same `ga4 link` CLI command — no Go CLI change.
- **All tools now declare MCP `annotations`** (`title` plus `readOnlyHint` / `destructiveHint` / `idempotentHint` / `openWorldHint`). These drive auto-permission behavior and are required for directory submission.
- **`seo_page_audit` / `seo_audit_batch` descriptions** now state they fetch user-supplied URLs over HTTP.

### Fixed

- **MCP server resolves the `ga4` binary from `PATH`** when neither `GA4_BINARY_PATH` nor the repo-root `ga4` is present. A globally installed `ga4` now works without a repo-root symlink. Resolution order: `GA4_BINARY_PATH` → repo-root `../../ga4` → `ga4` on `PATH`.
- **`serverInfo.version`** is now read from `package.json` instead of a hard-coded `1.0.0`.
- **Test suite no longer double-runs** the compiled `dist/**/*.test.js` copies (vitest now excludes `dist/`).
- **`gsc_sitemaps_list` parser tests** updated to the real CLI table format. The fixtures used a pipe-delimited table the CLI never emits (it renders space-padded `tabwriter` output); the parser was correct, the fixtures were stale.

## [2.4.0] - 2026-06-15

### Added

- **`seo_audit_batch` tool.** Audit many pages at once from an explicit `urls[]` list and/or a `sitemap` URL (sitemap-index files are followed and expanded). Runs the single-page auditor over each URL with bounded concurrency (same-host requests stay throttled to 1/sec for politeness) and returns per-URL results plus a summary (`audited`, `clean`, `pages_with_errors`, `total_error_issues`, `failed_fetch`). Honours `limit`, `concurrency`, `check_cwv`, `psi_strategy`, `psi_api_key`, `respect_robots`, `as_googlebot` (default `true`).

### Changed

- **`seo_page_audit` reads `PSI_API_KEY` from the environment.** Core Web Vitals now work without passing `psi_api_key` on every call — set `PSI_API_KEY` in the MCP server env (a per-call `psi_api_key` still takes precedence).
- **TROUBLESHOOTING: documented Mobile Usability and CWV false positives.** `MobileUsable: false` on every URL is an artifact of Google's deprecated Mobile Usability field (sunset Dec 2023), not a defect; `cwv_unavailable`/`psi_unavailable` means CWV were not measured, not that the page failed them.

## [1.0.0] - 2024-12-27

### Added

#### Core Infrastructure (Phase 1)
- MCP server initialization with stdio transport
- CLIExecutor class for spawning and managing ga4 binary subprocess
- ANSI color code stripper for clean output parsing
- Structured error handling with actionable suggestions
- TypeScript project setup with Vitest testing framework
- Comprehensive test suite with 593 passing tests

#### Output Parsing (Phase 2)
- OutputParser class with automatic format detection
- JSON output parsing with validation
- Table parsing (tablewriter format to structured arrays)
- CSV parsing with column header detection
- Markdown report parsing
- Smart format detection algorithm

#### GA4 Tools (Phase 3)
- **ga4_setup** - Setup GA4/GSC from YAML config with dry-run support
- **ga4_report** - Generate configuration reports (conversions, dimensions, metrics)
- **ga4_cleanup** - Remove unused conversions, dimensions, and metrics
- **ga4_link** - Manage external service integrations (BigQuery, Search Console, Channels)
- **ga4_validate** - Validate YAML configuration files with detailed error reporting

#### GSC Tools (Phase 4)
- **gsc_sitemaps_list** - List all sitemaps for a site
- **gsc_sitemaps_submit** - Submit new sitemap URLs
- **gsc_sitemaps_delete** - Remove sitemaps
- **gsc_sitemaps_get** - Get detailed sitemap information
- **gsc_inspect_url** - Inspect URL indexing status and mobile usability
- **gsc_analytics_run** - Generate search analytics reports with aggregates
- **gsc_monitor_urls** - Batch URL monitoring from config files

#### Documentation (Phase 5)
- Comprehensive README.md with usage examples
- CONFIGURATION.md with complete YAML reference
- CHANGELOG.md for version tracking
- Inline code documentation with JSDoc
- Troubleshooting guide for common issues

#### Features
- Structured JSON responses for all tools
- Dry-run mode for setup and cleanup operations
- Quota tracking for GSC API operations
- Error handling with exit codes and suggestions
- Support for multiple output formats (JSON, table, CSV, markdown)
- Automatic ANSI code stripping from CLI output
- Comprehensive input validation with Zod schemas
- Tool metadata with descriptions and input schemas

#### Testing
- 593 unit and integration tests
- Test coverage for all 12 tools
- CLI executor tests with mocked subprocesses
- Output parser tests with sample data
- Error handling tests for common scenarios
- Vitest configuration with coverage reporting

#### Developer Experience
- TypeScript with strict type checking
- ESLint configuration for code quality
- npm scripts for build, dev, and testing
- Clear error messages with actionable suggestions
- Modular architecture with separation of concerns

### Technical Details

#### Dependencies
- `@modelcontextprotocol/sdk` v1.25.1 - MCP protocol implementation
- `zod` v4.2.1 - Runtime type validation
- `csv-parse` v6.1.0 - CSV parsing
- `typescript` v5.9.3 - Type safety
- `vitest` v4.0.16 - Testing framework
- `eslint` v9.39.2 - Code linting

#### Architecture
```
mcp/
├── src/index.ts          - MCP server entry point
├── src/cli/              - CLI execution layer
├── src/tools/            - 12 tool implementations
├── src/utils/            - Utilities (ANSI strip, errors)
├── src/types/            - TypeScript type definitions
└── tests/                - 593 comprehensive tests
```

#### Performance
- Average tool execution time: 1-5 seconds
- CLI subprocess timeout: 30 seconds (default), 5 minutes (max)
- Minimal memory footprint: <50MB
- Fast startup time: <500ms

### Known Limitations
- GSC API quota: 2,000 queries/day (Google-imposed limit)
- BigQuery links: List-only support (API limitation)
- Audiences: Cannot be created programmatically (API limitation)
- Search Console links: Manual setup required (API limitation)

### Migration Guide
- First release - no migration needed

### Contributors
- Initial implementation by Claude Code (MCP Agent)
- GA4 Manager CLI by @garbarok

---

## [Unreleased]

### Planned
- Caching layer for repeated queries
- Batch operation support for multiple configs
- Enhanced analytics with insights and recommendations
- Performance monitoring and metrics
- Extended error recovery with retry logic
- Support for custom channel group templates

---

## Version Comparison

| Version | Tools | Tests | Features |
|---------|-------|-------|----------|
| 1.0.0   | 12    | 593   | Complete MCP implementation |

---

For detailed tool documentation, see [README.md](./README.md).
For configuration reference, see [CONFIGURATION.md](./CONFIGURATION.md).
