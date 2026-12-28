#!/usr/bin/env bash
# Prints the number of the open issue with exactly this title, or nothing. REPO names the
# repository.
#
#   find-issue.sh <title>
set -euo pipefail

here="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
# shellcheck source=scripts/github.sh
source "$here/github.sh"

TITLE="${1:?the title}"
export TITLE
ask gh issue list --repo "$REPO" --state open --limit 200 --json number,title \
  --jq '[.[] | select(.title == env.TITLE) | .number][0] // empty'
