#!/usr/bin/env bash
# Merges a pull request whose required checks passed, and writes merged=true to GITHUB_OUTPUT.
# When its approval was withdrawn it writes withdrawn=true and merges nothing. It writes nothing,
# and succeeds, when the pull request was closed or its branch moved. GitHub may still refuse the
# merge for a short while after the last check passed, so a refusal is tried again, up to 15 times.
#
# REPO, PULL_REQUEST and TIP name the pull request and the commit to merge. approval-stands.sh
# says what it reads.
set -euo pipefail

here="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
# shellcheck source=scripts/github.sh
source "$here/github.sh"

for attempt in $(seq 15); do
  stands="$(bash "$here/approval-stands.sh")"
  if [ "$stands" != yes ]; then
    echo "::notice::Not merged: the approval was withdrawn."
    echo "withdrawn=true" >> "$GITHUB_OUTPUT"
    exit 0
  fi
  if gh pr merge "$PULL_REQUEST" --repo "$REPO" --merge --admin --match-head-commit "$TIP"; then
    echo "merged=true" >> "$GITHUB_OUTPUT"
    exit 0
  fi
  state="$(ask gh pr view "$PULL_REQUEST" --repo "$REPO" --json state,headRefOid --jq '.state + " " + .headRefOid')"
  case "$state" in
    "MERGED "*)
      echo "merged=true" >> "$GITHUB_OUTPUT"
      exit 0
      ;;
    "OPEN $TIP") echo "Refused on attempt $attempt; trying again." ;;
    *)
      echo "Closed, or the branch moved: it needs a new approval."
      exit 0
      ;;
  esac
  sleep "${WAIT:-20}"
done
echo "::error::GitHub refused the merge 15 times."
exit 1
