#!/bin/bash
# Run one agent replicate. Usage: run_agent.sh <run_dir> <T1|T2>
set -u
D="$1"; T="$2"; HERE="$(cd "$(dirname "$0")" && pwd)"
echo '{"mcpServers":{}}' > "$D/empty-mcp.json"
cd "$D/repo" || exit 1
start=$(date +%s)
claude -p "$(cat "$HERE/tasks/$T.md")" --model sonnet \
  --settings "{\"claudeMdExcludes\":[\"$HOME/.claude/CLAUDE.md\",\"$HOME/.claude/RTK.md\"]}" \
  --setting-sources project,local --strict-mcp-config --mcp-config "$D/empty-mcp.json" \
  --dangerously-skip-permissions --max-budget-usd 6 --no-session-persistence \
  --output-format stream-json --verbose > "$D/transcript.jsonl" 2> "$D/stderr.txt"
echo "{\"exit\":$?,\"seconds\":$(( $(date +%s) - start ))}" > "$D/run.json"
