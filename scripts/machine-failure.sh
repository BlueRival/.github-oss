#!/usr/bin/env bash
# Succeeds when every run behind a failed check failed only because GitHub found no machine for
# a job, and will be started again. CHECKS is the list that `gh pr checks` prints.
set -euo pipefail

here="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
# shellcheck source=scripts/github.sh
source "$here/github.sh"
runs="$(jq -r '[.[] | select(.bucket == "fail") | .link |
  capture("/actions/runs/(?<run>[0-9]+)").run] | unique[]' <<< "${CHECKS:?}")"
[ -n "$runs" ] || exit 1
for run in $runs; do
  attempt="$(ask gh api "repos/${REPO:?}/actions/runs/$run" --jq .run_attempt)"
  jobs="$(bash "$here/failed-jobs.sh" "$run" "$attempt")"
  decision="$(JOBS="$jobs" ATTEMPT="$attempt" node "$here/rerun.mts")"
  echo "Run $run: $decision"
  case "$decision" in
    rerun:*) ;;
    *) exit 1 ;;
  esac
done
