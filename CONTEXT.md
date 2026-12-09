# GA4 Manager — Domain Context

This file defines the canonical vocabulary for this project. When naming things in issues, ADRs, refactor proposals, test names, or commit messages, use these terms exactly. Don't drift to synonyms listed under "avoid".

## Framing

GA4 Manager is a generic, open-source CLI. It has one type of consumer — the **Operator** — and no first-class downstream projects. The configs under `configs/examples/` are illustrative templates; any config that happens to be checked in elsewhere in the repo (e.g. `configs/<name>.yaml`) is a sample, not a stakeholder. Feature requests should describe what the Operator can do with the tool against *their* GA4 properties and GSC sites, not against any specific site the maintainers happen to run.

---

## Core Concepts

### Operator
The person running the GA4 Manager CLI (or driving the MCP server) against one or more of their own GA4 properties and GSC sites. The Operator owns the YAML config(s), supplies the credentials via ADC, and decides where state and credentials live. Whenever this document or an ADR says "the Operator does X" it means the human in front of the tool, not the tool's maintainers.

Avoid: "user", "customer", "client" (those carry product connotations this tool doesn't have).

### Property
A Google Analytics 4 property identified by a numeric **property ID** (e.g. `123456789`). Distinct from a GCP project. All GA4 Admin API calls use the resource path `properties/{propertyID}`.

Avoid: "analytics account", "GA4 account", "site".

### Conversion event
A GA4 event marked as a conversion. Has a **counting method**: `ONCE_PER_SESSION` or `ONCE_PER_EVENT`. Created via the `ConversionEvents` API resource.

Avoid: "goal", "conversion action".

### Custom dimension
A user-defined event parameter registered with GA4 for use in reports. Has a **parameter name** (the slug used in tracking code) and a **scope**: `EVENT`, `USER`, or `ITEM`.

Avoid: "custom attribute", "dimension parameter".

### Custom metric
A user-defined numeric measurement registered with GA4. Has a **parameter name**, a **measurement unit** (`STANDARD`, `CURRENCY`, `MILLISECONDS`, `SECONDS`, `MINUTES`, `HOURS`, `FEET`, `METERS`, `KILOMETERS`, `MILES`), and a **scope** (always `EVENT`). Currency metrics additionally require a **restricted metric type**: `COST_DATA` or `REVENUE_DATA`.

Avoid: "custom KPI", "metric parameter".

### Calculated metric
A derived metric defined by a formula over other metrics. Not backed by raw event data; computed at query time.

### Parameter name
The lowercase slug that identifies a custom dimension or metric in GA4 (e.g. `user_tier`, `cart_value`). **Permanently reserved after archiving** — the name cannot be reused even after the resource is deleted or archived. Additionally, names starting with `google_`, `ga_`, or `firebase_` are rejected at validation time, and a set of specific names (`session_id`, `user_id`, `ga_session_id`, `ga_session_number`, `engagement_time_msec`, `firebase_screen`, `firebase_screen_class`) are permanently blocked by the API regardless of prefix. See `docs/agents/ga4-constraints.md` for the full list.

Avoid: "parameter key", "metric slug".

### Tier
The GA4 property tier: `standard` (free) or `360` (paid). Governs resource limits — 30 vs 50 conversions; 50 vs 125 dimensions and metrics. Config files specify tier via the `tier` field; defaults to `standard`.

### Priority
An optional field (`high`, `medium`, `low`) on conversions, dimensions, and metrics. When a config contains more resources than the tier allows, setup creates high-priority resources first and drops lower-priority ones rather than failing. Defaults to low when omitted.

### Archiving
GA4's "soft delete" for custom dimensions and metrics. Archiving hides a resource from reports but permanently reserves its parameter name. **Cleanup operations archive resources, not delete them.**

Avoid: "deleting a dimension", "removing a metric" (unless you mean the config entry, not the GA4 resource).

### Setup
The idempotent operation of creating GA4 resources from a YAML config file. Resources that already exist are skipped (not overwritten). Supports `--dry-run` to preview without applying.

### GSC site
A Search Console verified property. Three formats: `sc-domain:example.com` (domain property, covers all subdomains and protocols), `https://example.com/` (URL-prefix property, covers exact prefix only), or `sc-creator-profile:tiktok.com/user/xyz` (platform property: a YouTube, Instagram, TikTok or X profile; search analytics only, no sitemaps or URL inspection).

### Generative AI scope
The Search Analytics `scope=generativeAi` slice: clicks, impressions and CTR from AI Overviews, AI Mode and Discover generative AI only. No position, no query dimension; data from 2026-05-18. The default scope is `overall`.

Avoid: "GSC property", "Search Console account".

### ADC (Application Default Credentials)
Google's credential discovery chain. Supports both user credentials (via `gcloud auth application-default login`) and service account keys (via `GOOGLE_APPLICATION_CREDENTIALS` env var). The project uses ADC for all API calls.

### MCP tool
One of the structured operations exposed by the MCP server in `mcp/` to AI assistants. Each tool maps to either a CLI command (spawned as a subprocess) or a native TypeScript implementation. The tool registry is the authoritative list; documentation should not hard-code a count.

---

## SEO Diagnostics

The four canonical signals the GSC analysis commands report (decay, CTR anomaly, opportunity, cannibalisation), followed by the supporting diagnostic terms. Each is a strict, mutually-exclusive predicate over a query×page row, defined so that a given comparison window classifies a page into at most one of decay/CTR anomaly. Opportunity and cannibalisation are orthogonal — a page may simultaneously be an opportunity and a cannibalisation participant.

### Decay
A page slipping in ranking, with downstream traffic loss. Position-driven.

```
decay ≔ position_delta ≥ +1.0 AND clicks_delta ≤ -20%
```

Avoid: "traffic drop", "ranking loss" (decay is the specific predicate above).

### CTR anomaly
A page holding its position but converting fewer clicks per impression. Snippet-driven — usually a SERP feature stealing clicks, a competitor's better title, or stale meta description.

```
ctr_anomaly ≔ |position_delta| < 1.0 AND ctr_delta ≤ -30%
```

Avoid: "title rot" (use CTR anomaly).

### Opportunity
A page ranking on page 1–2 but under-converting relative to its peer group. Tuning candidate — usually title/meta optimisation.

```
opportunity ≔ position ∈ [5, 20] AND ctr < category_median_ctr
```

**Category (v1):** the position bucket. For a row at position *p*, `category_median_ctr` is the median CTR of all rows in the same site/window at `round(p)`. This is the industry-standard position-CTR-curve approach and requires zero config. The term *category* is intentionally left abstract so it can later graduate to a page-template clustering (e.g. `/calculator/*` vs `/blog/*`) without renaming the concept.

**Granularity:** an opportunity is evaluated either per query × page (the default) or per **page**. At page granularity the peer group is other pages in the same position bucket, and the published baseline position-CTR curve is a floor on the expected CTR: a page is never excused because its neighbours also under-convert.

Avoid: "easy win", "low-hanging fruit".

### Anonymized share
The fraction of a page's search impressions that Search Console does not attribute to any disclosed query (privacy-filtered and rare queries). A high anonymized share means an opportunity lives in a long tail the Operator cannot inspect query by query.

Avoid: "hidden queries", "(not provided)".

### Cannibalisation
Two or more pages on the same site ranking for the same query, splitting authority.

```
cannibalisation ≔ ≥2 pages on the same query with impressions ≥ 10
```

The `canonical_candidate` field on a cannibalisation result is a heuristic: it is the page with the highest current impressions on the query, **not** Google's chosen canonical. For migrating sites GSC may still attribute impressions to a legacy URL inside its 28-day window, so the impression leader can be the page the Operator intends to redirect away from. When precision matters, callers can request a per-page coverage_state lookup which annotates each finding with a severity tier:

- `actionable` — every page in the result is in a non-redirect coverage state.
- `consolidating` — at least one page is `Page with redirect`; the migration is mid-flight and the finding will decay out of the GSC attribution window on its own.

Avoid: "duplicate ranking", "query overlap".

### Cross-language ranking
A query written in one language of a translation pair earning impressions on the pair's page in the other language. Distinct from cannibalisation: the two pages are intended equivalents, and the fix is hreflang wiring, not consolidation.

Avoid: "wrong-language cannibalisation".

### URL hygiene issue
A URL that earns search impressions but should never be a standalone search result: a malformed path, an in-page fragment, a framework asset route, a query-string duplicate of an indexed URL, or (informational only) a legal/utility page.

Avoid: "junk URL", "index bloat" (index bloat is the aggregate effect, not the per-URL finding).

---

## Growth Planning

### Growth brief
The per-site, cross-source summary an Operator or assistant starts a growth plan from: search, traffic and ad-revenue KPIs with period-over-period deltas, top pages by revenue, the highest-impact diagnostic findings, and the data gaps that limit it. It reports facts; it does not prescribe the plan.

Avoid: "report", "dashboard", "audit".

### Data gap
A source a growth brief could not use for a site — not configured, failed, or empty (e.g. no ad revenue attributed because AdSense is not linked to the property). A brief with data gaps is still a successful brief.

---

---

## SEO Workspace (OpenSEO parity)

### Project context
The per-site shared memory every agent reads first:
- brand name;
- prose sections: business_overview, current_goal, positioning, writing_preferences, custom;
- competitors;
- key pages with a role (hub, spoke, money, other);
- the research log.

It is stored as `project-context.<site>.json` in the state directory.

Avoid: "project settings", "site profile".

### Research log
The dated list, inside a project context, of paid lookups already bought for a site: endpoint, key parameters and cost. It is appended automatically after any billed DataForSEO call. An agent checks it before buying the same data again.

### Lookup cache
On-disk copies of paid DataForSEO responses, per site and request parameters, valid for a TTL: 6 h for SERPs, 24 h for Labs data, 7 days for AI answers. A cached result costs nothing and says it came from cache.

### Cost gate
The check a paid tool runs before spending: price every planned request from DataForSEO's price list, compare the total with `max_cost_usd` and the account balance, then refuse or proceed. With `estimate_only` the tool only reports the estimate.

### Site audit
A background crawl of one site from a start URL, with its stored pages, site-wide issues and optional Lighthouse runs. It is identified by an audit id per site.

Avoid: "scan", "crawl report" (the crawl is one phase of the audit).

### Page opportunity
A Search Console page ranking in a position band (default 4–20), joined with its GA4 organic landing-page outcomes. It is scored as `0.5 demand + 0.3 business value + 0.2 reachability`. It is distinct from an *Opportunity* (above): that one is defined by CTR against peers, this one by demand and outcomes.

### data_through
The last date Search Console has final data for. Performance results report it so that a reporting lag is never read as a drop.

### Change impact
The before/after comparison of Search Console metrics around a dated change, over equal windows that skip the change day and end at `data_through`. Its verdict is one of too_early, improved, worse or flat.

## Resource Limits (Quick Reference)

| Resource | Standard | GA4 360 |
|----------|----------|---------|
| Conversion events | 30 | 50 |
| Custom dimensions | 50 | 125 |
| Custom metrics | 50 | 125 |

---

## Layers

```
YAML config
    ↓
cmd/           CLI entry points (Cobra commands)
    ↓
internal/ga4/  GA4 Admin API client (rate-limited, idempotent)
    ↓
Google Analytics Admin API v1alpha

mcp/           TypeScript MCP server (stdio) and the ga4m CLI
    ↓ src/dispatch.ts (one path for both front ends)
    ↓ (spawns or calls)
cmd/ binary or native fetch
    ↓
.ga4-state/    project-local state (ADR-0005, ADR-0006)
```

The `internal/ga4/` package owns all GA4 API interaction. `cmd/` orchestrates config loading, validation, and output. The MCP server in `mcp/` is a separate process that invokes the CLI or makes direct API calls for tools that don't fit the CLI pattern. `ga4m` runs the same registry from a terminal, so every MCP tool is also a CLI command (ADR-0006).
