#!/usr/bin/env bash
# Prints .github/pipeline.json of the target branch of a pull request. The branch of an older
# major version has none until the pull request that brings it is merged, so until then this
# prints the one of the default branch.
#
#   target-settings.sh <target branch> <default branch> [<approved commit>]
#
# A pull request never chooses its own settings, with one exception: in a new repository no
# branch has any, and the first pull request brings them. Only then are those of the approved
# commit printed. The caller leaves that commit out for a pull request from a fork.
set -euo pipefail
target="${1:?the target branch}"
default="${2:?the default branch}"
approved="${3:-}"
file=.github/pipeline.json

# Whether the commit or branch has the file. One that does not exist ends the script.
has_settings() {
  local found
  found="$(git ls-tree --name-only "$1" -- "$file")" || exit 1
  [ -n "$found" ]
}

if has_settings "$target"; then
  from="$target"
elif has_settings "$default"; then
  echo "$target has no $file: using the one of $default." >&2
  from="$default"
elif [ -n "$approved" ] && has_settings "$approved"; then
  echo "$default has no $file yet: using the one of the approved commit." >&2
  from="$approved"
else
  echo "$default has no $file. The first pull request that brings it must come from a branch of this repository." >&2
  exit 1
fi
git show "$from:$file"
