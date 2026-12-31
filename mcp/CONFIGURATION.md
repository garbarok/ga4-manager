# GA4 Manager MCP Configuration Guide

Complete guide for configuring the GA4 Manager MCP server across different clients and environments.

## Table of Contents

- [Installation](#installation)
- [Client Setup](#client-setup)
  - [Claude Desktop](#claude-desktop)
  - [Claude CLI](#claude-cli)
  - [VS Code](#vs-code)
  - [Cursor](#cursor)
  - [Cline](#cline)
- [Environment Variables](#environment-variables)
- [YAML Configuration](#yaml-configuration)
- [Advanced Configuration](#advanced-configuration)

---

## Installation

### Prerequisites

1. **Build the ga4 binary**:
   ```bash
   cd /path/to/ga4-manager
   make build
   # Verify: ./ga4 --version
   ```

2. **Install MCP server dependencies**:
   ```bash
   cd /path/to/ga4-manager/mcp
   npm install
   npm run build
   ```

3. **Google Cloud credentials**:
   - Create a service account with GA4 and GSC permissions
   - Download JSON credentials
   - Note the file path

---

## Client Setup

### Claude Desktop

**Config Location:** `~/.config/claude-desktop/config.json` (macOS/Linux) or `%APPDATA%\Claude\config.json` (Windows)

#### Basic Setup

```json
{
  "mcpServers": {
    "ga4-manager": {
      "command": "node",
      "args": [
        "/absolute/path/to/ga4-manager/mcp/dist/index.js"
      ],
      "env": {
        "GOOGLE_APPLICATION_CREDENTIALS": "/absolute/path/to/credentials.json",
        "GOOGLE_CLOUD_PROJECT": "your-gcp-project-id",
        "GA4_BINARY_PATH": "/absolute/path/to/ga4-manager/ga4"
      }
    }
  }
}
```

#### With Default Property ID

```json
{
  "mcpServers": {
    "ga4-manager": {
      "command": "node",
      "args": [
        "/absolute/path/to/ga4-manager/mcp/dist/index.js"
      ],
      "env": {
        "GOOGLE_APPLICATION_CREDENTIALS": "/absolute/path/to/credentials.json",
        "GOOGLE_CLOUD_PROJECT": "your-gcp-project-id",
        "GA4_BINARY_PATH": "/absolute/path/to/ga4-manager/ga4",
        "GA4_DEFAULT_PROPERTY_ID": "123456789",
        "GSC_DEFAULT_SITE": "sc-domain:example.com"
      }
    }
  }
}
```

**Restart Claude Desktop** to apply changes.

### Claude CLI

Install using `claude mcp add` command:

```bash
# Add GA4 Manager MCP server
claude mcp add \
  --name ga4-manager \
  --transport stdio \
  --command "node" \
  --args "/absolute/path/to/ga4-manager/mcp/dist/index.js" \
  --env "GOOGLE_APPLICATION_CREDENTIALS=/absolute/path/to/credentials.json" \
  --env "GOOGLE_CLOUD_PROJECT=your-gcp-project-id" \
  --env "GA4_BINARY_PATH=/absolute/path/to/ga4-manager/ga4"
```

**With default property ID:**

```bash
claude mcp add \
  --name ga4-manager \
  --transport stdio \
  --command "node" \
  --args "/absolute/path/to/ga4-manager/mcp/dist/index.js" \
  --env "GOOGLE_APPLICATION_CREDENTIALS=/absolute/path/to/credentials.json" \
  --env "GOOGLE_CLOUD_PROJECT=your-gcp-project-id" \
  --env "GA4_BINARY_PATH=/absolute/path/to/ga4-manager/ga4" \
  --env "GA4_DEFAULT_PROPERTY_ID=123456789" \
  --env "GSC_DEFAULT_SITE=sc-domain:example.com"
```

**Verify installation:**

```bash
claude mcp list
# Should show: ga4-manager ✓ Connected
```

**Update existing server:**

```bash
claude mcp update ga4-manager \
  --env "GA4_DEFAULT_PROPERTY_ID=NEW_PROPERTY_ID"
```

**Remove server:**

```bash
claude mcp remove ga4-manager
```

### VS Code

Use the [MCP Extension](https://marketplace.visualstudio.com/items?itemName=modelcontextprotocol.mcp-vscode)

1. **Install MCP extension**:
   ```bash
   code --install-extension modelcontextprotocol.mcp-vscode
   ```

2. **Configure in settings.json**:
   - Open: `Cmd+Shift+P` → "Preferences: Open Settings (JSON)"
   - Add:
   ```json
   {
     "mcp.servers": {
       "ga4-manager": {
         "command": "node",
         "args": [
           "/absolute/path/to/ga4-manager/mcp/dist/index.js"
         ],
         "env": {
           "GOOGLE_APPLICATION_CREDENTIALS": "/absolute/path/to/credentials.json",
           "GOOGLE_CLOUD_PROJECT": "your-gcp-project-id",
           "GA4_BINARY_PATH": "/absolute/path/to/ga4-manager/ga4",
           "GA4_DEFAULT_PROPERTY_ID": "123456789"
         }
       }
     }
   }
   ```

3. **Reload window**: `Cmd+Shift+P` → "Developer: Reload Window"

### Cursor

Cursor uses the same config format as VS Code:

1. **Open Cursor settings**: `Cmd+,`
2. **Search**: "MCP" or "Model Context Protocol"
3. **Add server configuration**:

```json
{
  "mcp.servers": {
    "ga4-manager": {
      "command": "node",
      "args": [
        "/absolute/path/to/ga4-manager/mcp/dist/index.js"
      ],
      "env": {
        "GOOGLE_APPLICATION_CREDENTIALS": "/absolute/path/to/credentials.json",
        "GOOGLE_CLOUD_PROJECT": "your-gcp-project-id",
        "GA4_BINARY_PATH": "/absolute/path/to/ga4-manager/ga4",
        "GA4_DEFAULT_PROPERTY_ID": "123456789"
      }
    }
  }
}
```

**Restart Cursor** to load the server.

### Cline

For Cline (VS Code extension), configure via Cline settings:

1. Open Cline settings
2. Navigate to MCP servers
3. Add server:

```json
{
  "name": "ga4-manager",
  "command": "node",
  "args": [
    "/absolute/path/to/ga4-manager/mcp/dist/index.js"
  ],
  "env": {
    "GOOGLE_APPLICATION_CREDENTIALS": "/absolute/path/to/credentials.json",
    "GOOGLE_CLOUD_PROJECT": "your-gcp-project-id",
    "GA4_BINARY_PATH": "/absolute/path/to/ga4-manager/ga4"
  }
}
```

---

## Environment Variables

### Required Variables

| Variable | Description | Example |
|----------|-------------|---------|
| `GOOGLE_APPLICATION_CREDENTIALS` | Path to service account JSON | `/path/to/credentials.json` |
| `GOOGLE_CLOUD_PROJECT` | GCP project ID | `my-analytics-project` |
| `GA4_BINARY_PATH` | Path to ga4 binary | `/path/to/ga4-manager/ga4` |

> **No new variables required for v2.1.0 tools.** The three new tools (`gsc_traffic_compare`, `ga4_consent_health`, `seo_page_audit`) reuse the same `GOOGLE_APPLICATION_CREDENTIALS` service account. See [PERMISSIONS.md](./PERMISSIONS.md) for how to grant the service account access to GSC sites and GA4 properties.

### Optional Variables

| Variable | Description | Default | Example |
|----------|-------------|---------|---------|
| `GA4_DEFAULT_PROPERTY_ID` | Default GA4 property ID | None | `123456789` |
| `GSC_DEFAULT_SITE` | Default GSC site URL | None | `sc-domain:example.com` |
| `GA4M_CONFIG_DIR` | Extra directories of operator configs (`:`-separated), searched before `./configs`, `configs/` next to the `ga4` binary and `~/.config/ga4-manager/configs`. Applies to config names and `all: true`; a config path is still read relative to the working directory. | None | `/path/to/configs` |
| `GA4_CREDENTIALS_B64` | Base64 of a Google credential JSON (service-account key or ADC `authorized_user` file), for cloud sessions and CI where there is no key file. Written to a private temp file at startup; a `GOOGLE_APPLICATION_CREDENTIALS` that names a readable file wins. See [CLOUD.md](./CLOUD.md). | None | `eyJ0eXBlIjoi...` |
| `GA4M_STATE_DIR` | Directory for local state: project context, research log, lookup cache, site audits, reports, rank trackers. Without it, state goes in `.ga4-state/` next to the config, else in the working directory (`~/.ga4-state` when the server starts in `/`). Set it when one server serves several repos, so a site's history stays in one place. | None | `~/.ga4-state` |
| `GA4_TIMEOUT` | CLI execution timeout (ms) | `30000` | `60000` |
| `PSI_API_KEY` | PageSpeed Insights API key for Core Web Vitals in `seo_page_audit`/`seo_audit_batch`. Without it, keyless PSI is throttled and per-project quota is often 0. A per-call `psi_api_key` takes precedence. | None | `AIzaSy...` |
| `CRUX_API_KEY` | Chrome UX Report API key, for `field_data` (real-user p75 LCP/INP/CLS) in `seo_page_audit`. Falls back to `PSI_API_KEY` when unset. Missing key only produces a warning. | None | `AIzaSy...` |
| `CF_ACCOUNT_ID` | Cloudflare account ID, for `render_js: true` in `seo_page_audit`/`seo_audit_batch` (Browser Rendering — fetches the post-JavaScript DOM). Per-call `cf_account_id` takes precedence. | None | `a1b2c3...` |
| `CF_API_TOKEN` | Cloudflare API token with Browser Rendering access, paired with `CF_ACCOUNT_ID`. Per-call `cf_api_token` takes precedence. | None | `abcdef...` |
| `SITEONE_CRAWLER_PATH` | Path to the [SiteOne Crawler](https://github.com/janreges/siteone-crawler) binary, for `discover.siteone` in `seo_audit_batch`. When unset, `siteone-crawler` is looked up on `PATH`. The binary is never bundled. | `siteone-crawler` on PATH | `/opt/homebrew/bin/siteone-crawler` |
| `SITEONE_CRAWL_TIMEOUT_MS` | Milliseconds before the SiteOne crawl is killed (SIGKILL) and `discover.siteone` fails with a hint to lower `max_urls`. | `90000` | `120000` |
| `DATAFORSEO_USERNAME` | DataForSEO API login, for `keyword_volume`, `keyword_serp_snapshot`, `dataforseo_balance`, `llm_mentions`, `keyword_gap`, `ranked_keywords`, `keyword_ideas`, `google_trends`, `backlinks_overview`, `link_gap`. | None | `you@example.com` |
| `DATAFORSEO_PASSWORD` | DataForSEO API password, paired with `DATAFORSEO_USERNAME`. | None | `xxxxxxxx` |
| `INDEXNOW_KEY` | Default IndexNow key for `indexnow_submit` (8–128 chars of `a-zA-Z0-9-`). The key must also be hosted as `<key>.txt` at the site root (or at `key_location`) with the key as its only content. Per-call `key` takes precedence. | None | `a1b2c3d4e5f6` |
| `DATAFORSEO_ALLOW_RAW` | Set to `1` or `true` to enable `dataforseo_request`, which calls any DataForSEO v3 endpoint by path. Every call is billed; off by default. | None (disabled) | `1` |
| `VALUESERP_API_KEY` | ValueSERP API key, for `keyword_rank_check` (live Google rank for a domain/keyword pair). Per-call `api_key` takes precedence. | None | `xxxxxxxx` |
| `GA4M_ALLOW_DESTRUCTIVE` | Set to `1` or `true` to enable destructive tools (`ga4_cleanup`, `ga4_link_remove`, `gsc_sitemaps_delete`, `ga4_setup`). Off by default: they fail fast with `INVALID_INPUT` and a hint naming this variable. | Off | `1` |
| `GA4M_MAX_SPEND_USD` | Session cap on DataForSEO dollars actually billed. Checked before each paid call; the cost is known only after it, so one call can overshoot. `off` disables it. Resets when the server restarts. `dataforseo_balance` stays available and reports the session totals. | `5` | `2` |
| `GA4M_MAX_PAID_CALLS` | Session cap on paid requests of any provider (DataForSEO, ValueSERP, Cloudflare Browser Rendering). Bounds what a looping or prompt-injected agent can spend. `off` disables it. | `300` | `100` |
| `GA4M_READ_ONLY` | Set to `1` or `true` to refuse every tool that is not read-only. Takes precedence over `GA4M_ALLOW_DESTRUCTIVE`. | Off | `1` |

> **Keyword research providers are entirely optional.** `keyword_volume`, `keyword_serp_snapshot`, `keyword_rank_check` and the DataForSEO research tools (`dataforseo_balance`, `llm_mentions`, `keyword_gap`, `ranked_keywords`, `keyword_ideas`, `google_trends`, `backlinks_overview`, `link_gap`) only fail (with a clear `AUTH_DENIED`) when called without their respective credentials — no other tool is affected. See [PERMISSIONS.md](./PERMISSIONS.md) for where to get each credential.

### Using Default Property ID

When `GA4_DEFAULT_PROPERTY_ID` is set, you can omit `config_path` in tool calls:

**Without default:**
```typescript
ga4_report({
  "config_path": "configs/my-site.yaml"
})
```

**With default:**
```typescript
// Uses GA4_DEFAULT_PROPERTY_ID automatically
ga4_report({})
```

### Environment-Specific Configs

**Production:**
```json
{
  "env": {
    "GOOGLE_APPLICATION_CREDENTIALS": "/prod/credentials.json",
    "GA4_DEFAULT_PROPERTY_ID": "123456789",
    "GSC_DEFAULT_SITE": "sc-domain:example.com"
  }
}
```

**Development:**
```json
{
  "env": {
    "GOOGLE_APPLICATION_CREDENTIALS": "/dev/credentials.json",
    "GA4_DEFAULT_PROPERTY_ID": "987654321",
    "GSC_DEFAULT_SITE": "sc-domain:dev.example.com"
  }
}
```

---

## YAML Configuration

### Complete Config Reference

```yaml
# Project metadata
project:
  name: "My Website"                    # Required: Project name
  property_id: "123456789"              # Required: GA4 property ID
  timezone: "America/New_York"          # Optional: Property timezone

# GA4 configuration
ga4:
  # Conversion events
  conversions:
    - name: "article_read"              # Event name (lowercase, underscores)
      counting_method: "ONCE_PER_SESSION"  # "ONCE_PER_EVENT" | "ONCE_PER_SESSION"

    - name: "newsletter_subscribe"
      counting_method: "ONCE_PER_EVENT"

  # Custom dimensions
  dimensions:
    - parameter: "user_type"            # Parameter name (lowercase, underscores)
      display_name: "User Type"         # Display name (max 82 chars)
      scope: "USER"                     # "USER" | "EVENT" | "ITEM"

    - parameter: "article_category"
      display_name: "Article Category"
      scope: "EVENT"

  # Custom metrics
  metrics:
    - parameter: "reading_time"         # Parameter name
      display_name: "Reading Time"      # Display name
      scope: "EVENT"                    # "EVENT" only
      unit: "SECONDS"                   # "STANDARD" | "CURRENCY" | "SECONDS" | "MILLISECONDS"

    - parameter: "compression_ratio"
      display_name: "Compression Ratio"
      scope: "EVENT"
      unit: "STANDARD"

  # Cleanup configuration (optional)
  cleanup:
    conversions_to_remove:              # Events to archive
      - "old_event_name"
      - "deprecated_conversion"

    dimensions_to_remove:               # Dimensions to archive
      - "old_dimension"

    metrics_to_remove:                  # Metrics to archive
      - "old_metric"

# Google Search Console configuration
gsc:
  sites:
    - url: "sc-domain:example.com"      # Site URL (sc-domain: or https://)
      sitemaps:                         # Sitemap URLs to submit
        - "https://example.com/sitemap.xml"
        - "https://example.com/sitemap-pages.xml"

    - url: "https://subdomain.example.com"
      sitemaps:
        - "https://subdomain.example.com/sitemap.xml"

  # URL monitoring (optional)
  monitor_urls:                         # URLs to monitor for indexing
    - "https://example.com/"
    - "https://example.com/blog/"
    - "https://example.com/products/"
```

### Config Examples

#### Minimal Config

```yaml
project:
  name: "My Site"
  property_id: "123456789"

ga4:
  conversions:
    - name: "purchase"
      counting_method: "ONCE_PER_EVENT"
```

#### Blog Analytics Config

```yaml
project:
  name: "Tech Blog"
  property_id: "123456789"
  timezone: "America/New_York"

ga4:
  conversions:
    - name: "article_read"
      counting_method: "ONCE_PER_SESSION"
    - name: "newsletter_subscribe"
      counting_method: "ONCE_PER_EVENT"
    - name: "code_copy"
      counting_method: "ONCE_PER_EVENT"

  dimensions:
    - parameter: "article_category"
      display_name: "Article Category"
      scope: "EVENT"
    - parameter: "reading_completion"
      display_name: "Reading Completion"
      scope: "EVENT"
    - parameter: "reader_type"
      display_name: "Reader Type"
      scope: "USER"

  metrics:
    - parameter: "reading_time"
      display_name: "Reading Time"
      scope: "EVENT"
      unit: "SECONDS"
    - parameter: "scroll_depth"
      display_name: "Scroll Depth"
      scope: "EVENT"
      unit: "STANDARD"

gsc:
  sites:
    - url: "sc-domain:myblog.com"
      sitemaps:
        - "https://myblog.com/sitemap.xml"

  monitor_urls:
    - "https://myblog.com/"
    - "https://myblog.com/blog/"
```

#### E-commerce Config

```yaml
project:
  name: "Online Store"
  property_id: "987654321"

ga4:
  conversions:
    - name: "purchase"
      counting_method: "ONCE_PER_EVENT"
    - name: "add_to_cart"
      counting_method: "ONCE_PER_EVENT"
    - name: "begin_checkout"
      counting_method: "ONCE_PER_SESSION"

  dimensions:
    - parameter: "product_category"
      display_name: "Product Category"
      scope: "EVENT"
    - parameter: "payment_method"
      display_name: "Payment Method"
      scope: "EVENT"
    - parameter: "customer_type"
      display_name: "Customer Type"
      scope: "USER"

  metrics:
    - parameter: "cart_value"
      display_name: "Cart Value"
      scope: "EVENT"
      unit: "CURRENCY"
    - parameter: "checkout_time"
      display_name: "Checkout Time"
      scope: "EVENT"
      unit: "SECONDS"

gsc:
  sites:
    - url: "https://store.example.com"
      sitemaps:
        - "https://store.example.com/sitemap-products.xml"
        - "https://store.example.com/sitemap-categories.xml"
```

---

## Advanced Configuration

### Multiple Properties

Manage multiple GA4 properties with separate configs:

**Directory structure:**
```text
configs/
├── prod-site.yaml          # Production property
├── dev-site.yaml           # Development property
└── personal-blog.yaml      # Different property
```

**Switch between them:**
```typescript
// Production
ga4_setup({ "config_path": "configs/prod-site.yaml" })

// Development
ga4_setup({ "config_path": "configs/dev-site.yaml" })
```

### Config Validation

Always validate before applying:

```typescript
// 1. Validate config
ga4_validate({
  "config_file": "configs/my-site.yaml",
  "verbose": true
})

// 2. Dry-run setup
ga4_setup({
  "config_path": "configs/my-site.yaml",
  "dry_run": true
})

// 3. Apply setup
ga4_setup({
  "config_path": "configs/my-site.yaml"
})
```

### Workspace Configs

Share configs across team using Git:

```bash
git clone https://github.com/yourorg/analytics-configs
cd analytics-configs

# Create symlink to ga4-manager configs
ln -s $(pwd)/configs /path/to/ga4-manager/configs
```

**Team member setup:**
```json
{
  "env": {
    "GOOGLE_APPLICATION_CREDENTIALS": "~/.config/gcloud/analytics.json",
    "GA4M_CONFIG_DIR": "/path/to/analytics-configs/configs"
  }
}
```

### CI/CD Integration

Use in GitHub Actions or CI pipelines:

```yaml
# .github/workflows/analytics.yml
name: Update GA4

on:
  push:
    paths:
      - 'configs/**/*.yaml'

jobs:
  deploy:
    runs-on: ubuntu-latest
    steps:
      - uses: actions/checkout@v3

      - name: Setup Node
        uses: actions/setup-node@v3
        with:
          node-version: '20'

      - name: Install dependencies
        run: |
          cd mcp
          npm ci
          npm run build

      - name: Validate config
        run: ./ga4 validate --all --verbose
        env:
          GOOGLE_APPLICATION_CREDENTIALS: ${{ secrets.GCP_CREDENTIALS }}

      - name: Apply setup
        run: ./ga4 setup --all
        env:
          GOOGLE_APPLICATION_CREDENTIALS: ${{ secrets.GCP_CREDENTIALS }}
```

---

## Troubleshooting

### Config Not Found

**Error:** `Config file not found: configs/my-site.yaml`

**Fix:**
- Use absolute paths: `/Users/you/ga4-manager/configs/my-site.yaml`
- Or set `GA4M_CONFIG_DIR` and refer to the config by name where a tool accepts one (`ga4_link_*`, `all: true`)

### Property ID Conflicts

**Error:** `Property ID mismatch`

**Fix:**
- Ensure `GA4_DEFAULT_PROPERTY_ID` matches config file `property_id`
- Or remove `GA4_DEFAULT_PROPERTY_ID` to use config file values only

### Permission Denied

**Error:** `Permission denied: /path/to/credentials.json`

**Fix:**
```bash
chmod 600 /path/to/credentials.json
```

### Tool Not Found

**Error:** `Tool not registered: ga4_setup`

**Fix:**
- Rebuild MCP server: `npm run build`
- Restart client (Claude Desktop, VS Code, etc.)
- Check server logs for errors

---

## Best Practices

1. **Use version control** for YAML configs
2. **Validate before applying** with `ga4_validate`
3. **Always use dry-run first** with `dry_run: true`
4. **Set default property IDs** for convenience
5. **Keep credentials secure** (never commit to Git)
6. **Use separate configs** for prod/dev/staging
7. **Monitor quota usage** in GSC responses
8. **Document custom dimensions** in config comments

---

## References

- [Main README](./README.md) - Tool documentation and examples
- [PERMISSIONS.md](./PERMISSIONS.md) - Service account access setup for GSC, GA4, and PSI
- [CHANGELOG](./CHANGELOG.md) - Version history
- [GA4 Admin API](https://developers.google.com/analytics/devguides/config/admin/v1)
- [Search Console API](https://developers.google.com/webmaster-tools/v1)
- [MCP Specification](https://modelcontextprotocol.io)
