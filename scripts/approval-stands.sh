#!/usr/bin/env bash
# Prints "yes" while an approval that let the pull request into the queue still stands, and "no"
# when every one was withdrawn: the label was taken off, or the review was dismissed. A start by
# hand cannot be withdrawn. Cancel the run instead.
#
# REPO and APPROVED_PULL_REQUEST name the pull request that was approved, which for a fork is not
# the one the queue merges. APPROVED_HEAD is its commit that was approved, and APPROVALS what
# approved-by.sh printed.
set -euo pipefail

here="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
# shellcheck source=scripts/github.sh
source "$here/github.sh"
# shellcheck source=scripts/approvals.sh
source "$here/approvals.sh"

while read -r by login; do
  case "$by" in
    hand) stands=true ;;
    # The label of somebody else who added it later is an approval of its own, with a turn of
    # its own.
    label)
      last="$(last_label "$APPROVED_PULL_REQUEST")"
      if [ "$last" = "labeled $login" ]; then stands=true; else stands=false; fi
      ;;
    review)
      reviews="$(approving_reviews "$APPROVED_PULL_REQUEST")"
      if grep -Fxq "$login $APPROVED_HEAD" <<< "$reviews"; then stands=true; else stands=false; fi
      ;;
    *)
      echo "Not an approval: $by $login" >&2
      exit 1
      ;;
  esac
  if [ "$stands" = true ]; then
    echo yes
    exit 0
  fi
done <<< "$APPROVALS"
echo no
