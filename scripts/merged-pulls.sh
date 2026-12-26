#!/usr/bin/env bash
# Prints the pull requests whose merge into a branch made a commit, as a JSON list, each with
# its number, base, mergeCommit and head. It reads the pull requests themselves: GitHub's list
# of the pull requests of a commit can stay empty long after a merge.
#
#   merged-pulls.sh <owner/repository> <branch> <commit>
set -euo pipefail

repository="${1:?owner/repository}"
base="${2:?the branch}"
commit="${3:?the commit}"

gh api --paginate \
  "repos/$repository/pulls?state=closed&base=$base&sort=updated&direction=desc&per_page=100" |
  jq -sc --arg commit "$commit" 'add // []
    | map(select(.merged_at != null and .merge_commit_sha == $commit)
      | {number, base: .base.ref, mergeCommit: .merge_commit_sha, head: .head.sha})'
