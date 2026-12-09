# GA4 Manager

CLI tool for managing Google Analytics 4 properties via the Admin API.
Uses `make` for build/test. MCP server in `mcp/` uses pnpm.

## Environment

Credentials: `GOOGLE_APPLICATION_CREDENTIALS` (in the environment or `.env`) when set, otherwise gcloud Application Default Credentials (`internal/credentials`). `GOOGLE_CLOUD_PROJECT` is optional.

## Constraints

See [`docs/agents/ga4-constraints.md`](docs/agents/ga4-constraints.md) for GA4 API limitations and permanently-reserved parameter names.

## Checks

CI (`.github/workflows/ci.yml`) is the gate; the commands to run it locally are in `CONTRIBUTING.md` → "What CI checks". Renaming a `ga4` command or flag means regenerating `testdata/cli-surface.json` (`go test ./cmd -run TestCLISurfaceGolden -update`); the MCP contract test then shows every tool that still builds the old arguments.
