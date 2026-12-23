#!/usr/bin/env bash
# Prints .github/pipeline.json of the target branch of a pull request. The branch of an older
# major version has none until the pull request that brings it is merged, so until then this
# prints the one of the default branch. It never reads the pull request itself.
#
#   target-settings.sh <target branch> <default branch>
set -euo pipefail
target="${1:?the target branch}"
default="${2:?the default branch}"
file=.github/pipeline.json

found="$(git ls-tree --name-only "$target" -- "$file")"
if [ -z "$found" ]; then
  echo "$target has no $file: using the one of $default." >&2
  target="$default"
fi
git show "$target:$file"
