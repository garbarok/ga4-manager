.PHONY: build install run clean test lint check check-mcp release release-mcp install-hooks

# Binary name
BINARY=ga4
INSTALL_PATH=/usr/local/bin

# Version (can be overridden, e.g., make VERSION=v1.0.0 build)
VERSION ?= $(shell git describe --tags --always --dirty 2>/dev/null || echo "dev")

# Build flags
LDFLAGS=-ldflags "-s -w -X 'github.com/garbarok/ga4-manager/cmd.Version=$(VERSION)'"

# Build the binary
build:
	@echo "Building $(BINARY) $(VERSION)..."
	@go build $(LDFLAGS) -o $(BINARY) .
	@echo "✓ Built $(BINARY) $(VERSION)"

# Install globally
install: build
	@echo "Installing $(BINARY) to $(INSTALL_PATH)..."
	@sudo mv $(BINARY) $(INSTALL_PATH)/$(BINARY)
	@echo "✓ Installed $(BINARY)"
	@echo "  Run with: ga4"

# Run without building
run:
	@go run main.go $(ARGS)

# Clean build artifacts
clean:
	@echo "Cleaning..."
	@rm -f $(BINARY)
	@go clean
	@echo "✓ Cleaned"

# Download dependencies
deps:
	@echo "Downloading dependencies..."
	@go mod download
	@echo "✓ Dependencies downloaded"

# Run tests
test:
	@go test -v ./...

# Run linter
# Pinned so local runs match. golangci-lint refuses to lint code that targets a
# newer Go than the one it was built with, so build it with the go.mod toolchain.
GO_TOOLCHAIN := $(shell go env GOVERSION)
GOLANGCI_LINT ?= GOTOOLCHAIN=$(GO_TOOLCHAIN) go run github.com/golangci/golangci-lint/v2/cmd/golangci-lint@v2.15.0
GORELEASER ?= go run github.com/goreleaser/goreleaser/v2@latest

lint:
	@echo "Running linter..."
	@$(GOLANGCI_LINT) run --timeout=5m
	@echo "✓ Linting passed"

# Run the same offline tests and build checks locally and in CI.
check: test lint check-mcp

check-mcp: build
	@test -x "$(CURDIR)/$(BINARY)"
	@cd mcp && pnpm install --frozen-lockfile
	@cd mcp && pnpm exec tsc --noEmit
	@cd mcp && pnpm run lint
	@cd mcp && pnpm run knip
	@cd mcp && pnpm run build
	@cd mcp && GA4_BINARY_PATH="$(CURDIR)/$(BINARY)" pnpm run test:run --reporter=dot

# Release from this machine (no CI). Tag first: git tag -a vX.Y.Z -m "..." && git push origin vX.Y.Z
release: test lint
	@GITHUB_TOKEN=$$(gh auth token) $(GORELEASER) release --clean

# Use the repo's git hooks (secrets, personal data, gofmt, commit messages)
install-hooks:
	@git config core.hooksPath .githooks
	@test -f .githooks/denylist.local || printf '# One personal identifier per line (site names, account IDs, emails). Gitignored.\n' > .githooks/denylist.local
	@echo "✓ Hooks enabled; list your personal identifiers in .githooks/denylist.local"

# Full MCP + CLI release: bump, changelog, tag, binaries, .mcpb, npm. Usage: make release-mcp V=4.1.0
release-mcp:
	@test -n "$(V)" || { echo "usage: make release-mcp V=X.Y.Z" >&2; exit 1; }
	@scripts/release-mcp.sh $(V)

# Help
help:
	@echo "GA4 Manager - Makefile targets:"
	@echo ""
	@echo "Build & Install:"
	@echo "  make build          - Build the binary"
	@echo "  make install        - Install globally to $(INSTALL_PATH)"
	@echo "  make clean          - Remove build artifacts"
	@echo ""
	@echo "Development:"
	@echo "  make run ARGS='...' - Run without building"
	@echo "  make deps           - Download dependencies"
	@echo "  make test           - Run tests"
	@echo "  make lint           - Run golangci-lint"
	@echo "  make check          - Run Go and MCP checks used by CI"
	@echo "  make release        - Test, lint and publish the current tag with GoReleaser"
	@echo "  make install-hooks  - Enable git hooks (secrets, personal data, gofmt)"
	@echo "  make release-mcp V=X.Y.Z - Bump, tag and publish CLI + MCP (GitHub, .mcpb, npm)"
	@echo ""
	@echo "Usage Examples:"
	@echo "  ./ga4 setup --config configs/my-project.yaml"
	@echo "  ./ga4 report --config configs/my-project.yaml"
	@echo "  ./ga4 cleanup --config configs/my-project.yaml --dry-run"
	@echo "  ./ga4 validate configs/examples/basic-ecommerce.yaml"
