#!/usr/bin/env bash
# Fail when a tracked file contains a real home directory path such as
# /Users/<name>/ or /home/<name>/: it leaks a username. Placeholder names used
# in docs and tests (you, user, yourusername, runner, ...) are allowed.
# Runs in CI; locally the pre-commit hook (scan-private.sh) covers your own $HOME.
set -euo pipefail
cd "$(git rev-parse --show-toplevel)"

allowed='you|user|username|yourusername|yourname|name|me|runner|example|USER|YOU'
hits="$(git grep -nIE '(/Users|/home)/[A-Za-z0-9._-]+/' -- . ':!pnpm-lock.yaml' ':!**/pnpm-lock.yaml' ':!**/package-lock.json' \
  | grep -vE "(/Users|/home)/(${allowed})/" || true)"

if [ -n "$hits" ]; then
  echo "Home directory paths found (they leak a username; use a placeholder such as /Users/you/):" >&2
  echo "$hits" >&2
  exit 1
fi
echo "No home directory paths found."
