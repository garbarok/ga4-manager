# Installation Guide

## Quick Install (macOS/Linux)

Release archives are named `ga4-manager-<version>-<os>-<arch>.tar.gz` (`.zip` on Windows) and contain the `ga4` binary. This looks up the latest version, downloads the archive for your machine, checks it against `checksums.txt` and installs `ga4`:

```bash
V=$(curl -fsSLI -o /dev/null -w '%{url_effective}' https://github.com/garbarok/ga4-manager/releases/latest | sed 's#.*/tag/v##')
OS=$(uname -s | tr '[:upper:]' '[:lower:]')                      # darwin or linux
ARCH=$(uname -m | sed 's/x86_64/amd64/; s/aarch64/arm64/')     # amd64 or arm64
F="ga4-manager-$V-$OS-$ARCH.tar.gz"
BASE="https://github.com/garbarok/ga4-manager/releases/download/v$V"

curl -fsSLO "$BASE/$F" && curl -fsSLO "$BASE/checksums.txt"
grep "  $F\$" checksums.txt | shasum -a 256 -c -
tar xzf "$F" ga4
sudo mv ga4 /usr/local/bin/ga4      # or any directory on your PATH, e.g. ~/.local/bin
rm "$F" checksums.txt

ga4 --version
```

### Windows (PowerShell)
```powershell
$V = (Invoke-RestMethod https://api.github.com/repos/garbarok/ga4-manager/releases/latest).tag_name.TrimStart('v')
$F = "ga4-manager-$V-windows-amd64.zip"   # windows-arm64 on ARM
Invoke-WebRequest -Uri "https://github.com/garbarok/ga4-manager/releases/download/v$V/$F" -OutFile $F
Expand-Archive -Path $F -DestinationPath ga4
# Move ga4\ga4.exe to a directory on your PATH, then:
ga4 --version
```

### Updating

From 5.2.1, `ga4 update` replaces the binary with the latest release after checking it against `checksums.txt` (`ga4 update --check` only reports versions). It also prints the latest MCP server version on npm. Older binaries: run the install steps again.

---

## Manual Installation

### 1. Download from GitHub Releases

Visit [https://github.com/garbarok/ga4-manager/releases](https://github.com/garbarok/ga4-manager/releases)

Download the appropriate binary for your platform:
- **macOS (Apple Silicon)**: `ga4-manager-<version>-darwin-arm64.tar.gz`
- **macOS (Intel)**: `ga4-manager-<version>-darwin-amd64.tar.gz`
- **Linux (x86_64)**: `ga4-manager-<version>-linux-amd64.tar.gz`
- **Linux (ARM64)**: `ga4-manager-<version>-linux-arm64.tar.gz`
- **Windows (x86_64)**: `ga4-manager-<version>-windows-amd64.zip`
- **Windows (ARM64)**: `ga4-manager-<version>-windows-arm64.zip`

Each archive contains the `ga4` binary (`ga4.exe` on Windows). Check it against `checksums.txt` from the same release.

### 2. Extract the Archive

**macOS/Linux**:
```bash
tar -xzf ga4-manager-*.tar.gz ga4
```

**Windows**:
Right-click the ZIP file and select "Extract All"

### 3. Move to PATH

**macOS/Linux**:
```bash
sudo mv ga4 /usr/local/bin/ga4
chmod +x /usr/local/bin/ga4
```

**Windows**:
Move `ga4.exe` to a directory in your PATH

### 4. Verify Installation

```bash
ga4 --version
ga4 --help
```

---

## Build from Source

### Prerequisites
- Go 1.27 or higher (`go.mod` pins 1.27.4; with the default `GOTOOLCHAIN=auto`, an older `go` downloads it automatically)
- Git

### Steps

```bash
# Clone repository
git clone https://github.com/garbarok/ga4-manager.git
cd ga4-manager

# Download dependencies
go mod download

# Build binary
make build

# Install globally (optional)
sudo make install
```

---

## Configuration

After installation, set up your Google Cloud credentials. The CLI uses the key file named by `GOOGLE_APPLICATION_CREDENTIALS` when it is set, and otherwise falls back to Application Default Credentials (ADC), the same way the MCP server does.

### Option 0: Use your Google account (Application Default Credentials)

No key file and no environment variable: log in once with `gcloud`. User credentials carry only the scopes granted at login, so request them explicitly:

```bash
gcloud auth application-default login \
  --scopes=https://www.googleapis.com/auth/cloud-platform,https://www.googleapis.com/auth/analytics.edit,https://www.googleapis.com/auth/webmasters
gcloud auth application-default set-quota-project your-project-id
```

Read-only scopes (`analytics.readonly`, `webmasters.readonly`, as in [mcp/PERMISSIONS.md](mcp/PERMISSIONS.md)) are enough for reports and `ga4 gsc analytics`; setup, cleanup and sitemap submit/delete need the edit scopes above.

To use a service account key instead, pick one of the options below.

### Option 1: Add to Shell Configuration (Recommended for Global Use)

This makes the credentials available every time you use the terminal.

**For Bash** (add to `~/.bashrc` or `~/.bash_profile`):
```bash
echo 'export GOOGLE_APPLICATION_CREDENTIALS="/path/to/your/credentials.json"' >> ~/.bashrc
echo 'export GOOGLE_CLOUD_PROJECT="your-project-id"' >> ~/.bashrc
source ~/.bashrc
```

**For Zsh** (add to `~/.zshrc`):
```bash
echo 'export GOOGLE_APPLICATION_CREDENTIALS="/path/to/your/credentials.json"' >> ~/.zshrc
echo 'export GOOGLE_CLOUD_PROJECT="your-project-id"' >> ~/.zshrc
source ~/.zshrc
```

**For Fish** (add to `~/.config/fish/config.fish`):
```bash
echo 'set -gx GOOGLE_APPLICATION_CREDENTIALS /path/to/your/credentials.json' >> ~/.config/fish/config.fish
echo 'set -gx GOOGLE_CLOUD_PROJECT your-project-id' >> ~/.config/fish/config.fish
source ~/.config/fish/config.fish
```

### Option 2: Use a Local `.env` File (Project-Specific)

If you're building from source or want project-specific credentials:

```bash
# Create a .env file in your working directory
cat > .env << 'EOF'
GOOGLE_APPLICATION_CREDENTIALS=/path/to/your/credentials.json
GOOGLE_CLOUD_PROJECT=your-project-id
EOF

# Set secure permissions
chmod 600 .env
```

The app will automatically load `.env` from your current directory.

### Option 3: Set for Current Session Only

```bash
# Export variables temporarily (only for current terminal session)
export GOOGLE_APPLICATION_CREDENTIALS="/path/to/your/credentials.json"
export GOOGLE_CLOUD_PROJECT="your-project-id"

# Now run ga4 commands
ga4 report --project my-project
```

**Security Best Practices:**
- Store credentials outside publicly accessible directories
- Set restrictive permissions: `chmod 600 /path/to/credentials.json`
- Never commit credential files to version control
- Use different service accounts for different environments

### Verify Setup

```bash
# Check version (should not show credential warning)
ga4 --version

# View available commands
ga4 --help

# Test with dry-run
ga4 setup --project my-project --dry-run
```

---

## Usage Examples

```bash
# View configuration reports
ga4 report --project my-project
ga4 report --project personal
ga4 report --all

# Setup GA4 properties (requires credentials)
ga4 setup --project my-project --dry-run  # Preview changes
ga4 setup --project my-project            # Apply changes

# Cleanup unused items
ga4 cleanup --project personal --dry-run    # Preview cleanup
ga4 cleanup --project personal              # Remove items

# Link external services
ga4 link status --project my-project
ga4 link channels --project my-project
```

---

## Troubleshooting

### Command not found

If you get "command not found" after installation:

1. Check if `/usr/local/bin` is in your PATH:
   ```bash
   echo $PATH
   ```

2. Add to PATH if missing (add to `~/.bashrc` or `~/.zshrc`):
   ```bash
   export PATH="/usr/local/bin:$PATH"
   ```

3. Reload shell configuration:
   ```bash
   source ~/.bashrc  # or ~/.zshrc
   ```

### Permission denied

If you get "permission denied":

```bash
chmod +x /usr/local/bin/ga4
```

### Credentials not found

Ensure your `.env` file exists and has the correct path:

```bash
cat .env
ls -l $(grep GOOGLE_APPLICATION_CREDENTIALS .env | cut -d= -f2)
```

---

## Updating

Clients do not update the MCP server on their own, and each install method updates differently. Run `server_info` from your assistant, or `ga4m server-info` in a terminal: it reports the running version, which tool groups are enabled, and why a group is off (for example, missing `DATAFORSEO_*` variables, no `ga4` binary, or read-only mode). If tools listed in [mcp/README.md](mcp/README.md) are missing, the client is running an older install.

### Claude Desktop (.mcpb bundle)

The bundle is a snapshot. It does not auto-update.

1. Download the latest `ga4-manager-mcp-<os>-<arch>.mcpb` from [GitHub Releases](https://github.com/garbarok/ga4-manager/releases/latest).
2. In Claude Desktop, open **Settings → Extensions**, remove **GA4 Manager**, then open the new `.mcpb` file to install it. Your settings (credentials path, API keys) are asked for again.
3. Restart Claude Desktop. Then ask: "run server_info" and check `version`.

If you configured Desktop by hand with `npx` in `claude_desktop_config.json`, follow the npx steps below instead.

### npx (Claude Desktop JSON config, Claude Code, Cursor, VS Code, Cline)

`npx ga4-manager-mcp` reuses whatever version it cached first. Pin `@latest` so every client start checks for a new release:

```json
{
  "mcpServers": {
    "ga4-manager": {
      "command": "npx",
      "args": ["-y", "ga4-manager-mcp@latest"]
    }
  }
}
```

If a client still starts an old version, clear the npx cache, then restart the client:

```bash
rm -rf ~/.npm/_npx
```

For Claude Code, re-register the server:

```bash
claude mcp remove ga4-manager
```

```bash
claude mcp add ga4-manager -- npx -y ga4-manager-mcp@latest
```

### Global npm install (and the `ga4m` command)

```bash
npm install -g ga4-manager-mcp@latest
```

```bash
ga4m --version
```

`ga4m` runs every MCP tool from the terminal: `ga4m list`, `ga4m help <tool>`, `ga4m <tool> --flag value`. See [ADR-0006](docs/adr/0006-native-tool-cli-parity-and-local-state.md).

### The `ga4` CLI binary

The MCP server calls the `ga4` binary for GA4 admin tools and most `gsc_*` diagnostics. From 5.2.1, run `ga4 update`. Older release binaries: re-download them (see [Quick Install](#quick-install-macoslinux)). Builds from source:

```bash
git pull && make build
```

The `.mcpb` bundle ships its own `ga4` binary, which updates when you reinstall the bundle.

---

## Uninstallation

### Remove global binary

```bash
sudo rm /usr/local/bin/ga4
```

### Remove repository (if built from source)

```bash
rm -rf ~/path/to/ga4-manager
```

---

## Next Steps

- Read the [README.md](README.md) for feature overview
- Check [SECURITY.md](SECURITY.md) for security best practices
- View [CLAUDE.md](CLAUDE.md) for development documentation
- Report issues at [GitHub Issues](https://github.com/garbarok/ga4-manager/issues)

---

## Support

For help and questions:
- GitHub Issues: [https://github.com/garbarok/ga4-manager/issues](https://github.com/garbarok/ga4-manager/issues)
- Documentation: [https://github.com/garbarok/ga4-manager](https://github.com/garbarok/ga4-manager)
