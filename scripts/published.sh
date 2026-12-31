#!/usr/bin/env bash
# Prints the published versions of a package as a JSON list: those that npm shows, and those that
# npm accepted and does not show yet. npm can take an hour to show a version, and no release waits
# for that. npm accepted a version when the job "Publish to npm" of its release passed.
#
# REPO names the repository, TAGS its version tags, one per line, and WORKFLOW the file name of the
# workflow that releases. Prints [] for a package that is not on npm yet.
#
#   published.sh <package>
set -euo pipefail
package="${1:?the name of the package}"

here="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
# shellcheck source=scripts/github.sh
source "$here/github.sh"

errors="$(mktemp)"
trap 'rm -f "$errors"' EXIT
if ! shown="$(npm view "$package" versions --json --prefer-online 2> "$errors")"; then
  # A package that is not on npm yet has no versions. Any other failure ends this.
  grep -q E404 "$errors" || { cat "$errors" >&2; exit 1; }
  echo '[]'
  exit 0
fi
# npm gives one version as text, not as a list.
PUBLISHED="$(jq -c 'if type == "array" then . else [.] end' <<< "$shown")"
export PUBLISHED

waiting="$(node "$here/behind.mts")"
for version in $waiting; do
  # GitHub gives the tag of a run that a tag started as its branch, and the newest run first.
  run="$(ask gh api "repos/$REPO/actions/workflows/$WORKFLOW/runs?branch=v$version&event=push" \
    --jq '.workflow_runs[0].id // empty')"
  [ -n "$run" ] || continue
  result="$(ask gh api "repos/$REPO/actions/runs/$run/jobs" --paginate \
    --jq '.jobs[] | select(.name | endswith("Publish to npm")) | .conclusion')"
  if [ "$result" = success ]; then
    PUBLISHED="$(jq -c --arg version "$version" '. + [$version]' <<< "$PUBLISHED")"
  fi
done
echo "$PUBLISHED"
