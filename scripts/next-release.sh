#!/usr/bin/env bash
# After npm accepted a release: starts the release after it again, when that one stopped because it
# came before its turn. When npm has every version, closes the issue that says it is behind.
#
# REPO, PACKAGE and TAG name the release. WORKFLOW is the file name of the workflow that releases,
# and BRANCH the default branch, which it is started on.
set -euo pipefail

tag_published="${TAG:?the tag that was published}"

here="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
# shellcheck source=scripts/github.sh
source "$here/github.sh"

export REPO WORKFLOW
TAGS="$(ask gh api "repos/$REPO/git/matching-refs/tags/v" --paginate --jq '.[].ref | ltrimstr("refs/tags/")')"
export TAGS
PUBLISHED="$(bash "$here/published.sh" "$PACKAGE")"
export PUBLISHED
next="$(VERSION="${tag_published#v}" node "$here/next-release.mts")"
case "$next" in
  "start: "*)
    tag="v${next#start: }"
    # GitHub gives the tag of a run that a tag started as its branch, and the newest run first.
    run="$(ask gh api "repos/$REPO/actions/workflows/$WORKFLOW/runs?branch=$tag&event=push" \
      --jq '.workflow_runs[0].id // empty')"
    if [ -z "$run" ]; then
      echo "$tag has no run yet. It is released when its run starts."
      exit 0
    fi
    failed="$(ask gh api "repos/$REPO/actions/runs/$run/jobs" --paginate \
      --jq '.jobs[] | select(.conclusion == "failure") | .name')"
    if [ -z "$failed" ]; then
      echo "Run $run releases $tag, and has not failed."
      exit 0
    fi
    # The run that this starts waits until run $run has ended.
    gh workflow run "$WORKFLOW" --repo "$REPO" --ref "$BRANCH" -f "retry=$run"
    echo "Starting the release of $tag again, in run $run."
    ;;
  "wait: "*) echo "npm still has to get ${next#wait: }." ;;
  done)
    issue="$(bash "$here/find-issue.sh" "npm is behind the releases")"
    if [ -n "$issue" ]; then
      gh issue close "$issue" --repo "$REPO" --comment "npm has every release now, up to $tag_published."
    fi
    ;;
esac
