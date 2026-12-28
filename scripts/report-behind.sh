#!/usr/bin/env bash
# Opens the issue that npm is behind the releases, with the release that stopped first and why.
# The releases after it stop because of that one, so an issue that is open says it already.
# next-release.sh closes it.
#
# REPO names the repository, TAG the release that stopped, WHY its reason, and URL its run.
set -euo pipefail

here="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
title="npm is behind the releases"
issue="$(bash "$here/find-issue.sh" "$title")"
if [ -n "$issue" ]; then
  echo "Issue $issue is open already."
  exit 0
fi
gh issue create --repo "$REPO" --title "$title" --body "The release $TAG stopped first: $WHY

$URL

Nobody has to do anything while npm is only slow: the release runs again by itself until npm shows its version, and starts the release after it. This issue is closed when npm has every release. When another issue says that a release failed, fix that one first."
