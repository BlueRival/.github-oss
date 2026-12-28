#!/usr/bin/env bash
# Puts a text on the open issue with this title, as a comment, or opens that issue with it. REPO
# names the repository.
#
#   report.sh <title> <text>
set -euo pipefail

here="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
title="${1:?the title}"
text="${2:?the text}"
issue="$(bash "$here/find-issue.sh" "$title")"
if [ -n "$issue" ]; then
  gh issue comment "$issue" --repo "$REPO" --body "$text"
else
  gh issue create --repo "$REPO" --title "$title" --body "$text"
fi
