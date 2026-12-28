#!/usr/bin/env bash
# Waits until the queue may merge a pull request, and writes what came of it to GITHUB_OUTPUT:
# ready=true, with the outside checks that are missing, or merged=true when it is merged already.
# It writes withdrawn=true when the approval was withdrawn. It writes nothing, and succeeds, when
# the pull request was closed or its branch moved. It fails when a required check failed.
#
# REPO, PULL_REQUEST, AUTHOR and BASE_BRANCH say which pull request. TIP is the commit to merge,
# and OLD the head before the queue pushed TIP. SINCE is the time this turn began, and OUTSIDE the
# JSON list of the outside checks. BOT_TOKEN is the token that may reopen the pull request.
# approval-stands.sh says what it reads.
set -euo pipefail

here="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
# shellcheck source=scripts/github.sh
source "$here/github.sh"

rerun=false
reopened=0
asked="$SINCE"
# GitHub may report the head the queue pushed over (OLD) for a while after the
# push. That is not a move: wait until it shows TIP, up to 30 reads.
stale=0
while true; do
  now="$(ask gh pr view "$PULL_REQUEST" --repo "$REPO" --json state,headRefOid --jq '.state + " " + .headRefOid')"
  case "$now" in
    "MERGED "*)
      echo "Merged."
      echo "merged=true" >> "$GITHUB_OUTPUT"
      exit 0
      ;;
    "CLOSED "*)
      echo "Closed without a merge."
      exit 0
      ;;
  esac
  case "${now#* }" in
    "$TIP") ;;
    "$OLD")
      stale=$((stale + 1))
      if [ "$stale" -gt 30 ]; then
        echo "::error::GitHub still shows $OLD as the head after 30 reads: approve the pull request again."
        exit 1
      fi
      sleep "${WAIT:-20}"
      continue
      ;;
    *)
      echo "The branch moved: it needs a new approval."
      exit 0
      ;;
  esac
  stands="$(bash "$here/approval-stands.sh")"
  if [ "$stands" != yes ]; then
    echo "::notice::Not merged: the approval was withdrawn."
    echo "withdrawn=true" >> "$GITHUB_OUTPUT"
    exit 0
  fi
  # The checks the branch requires are read each time, so a change to the rules
  # counts at once. A required check that has not reported yet is not in the list
  # of checks: it waits.
  required="$(ask gh api "repos/$REPO/rules/branches/$BASE_BRANCH" \
    --jq '[.[] | select(.type == "required_status_checks") | .parameters.required_status_checks[].context]')"
  # The runs are read before the checks: a run that ended has then reported each of its
  # checks. A run that a newer one replaces does not count (merge-rules.mts).
  runs="$(ask gh api --method GET "repos/$REPO/actions/runs" -f head_sha="$TIP" -F per_page=100 \
    --jq '[.workflow_runs[] | {id, number: .run_number, workflow: .workflow_id, event, status}]')"
  # gh exits with 8 while a check is pending, and fails before the first check
  # reports: both wait.
  checks="$(gh pr checks "$PULL_REQUEST" --repo "$REPO" --json name,bucket,startedAt,completedAt,link 2>/dev/null)" || true
  [ -n "$checks" ] || checks='[]'
  checks="$(CHECKS="$checks" RUNS="$runs" node "$here/current-checks.mts")"
  readiness="$(REQUIRED="$required" CHECKS="$checks" SINCE="$SINCE" RERUN="$rerun" \
    REOPENED="$reopened" ASKED="$asked" node "$here/merge-readiness.mts")"
  case "$readiness" in
    ready | "ready without: "*)
      missing="${readiness#ready}"
      missing="${missing# without: }"
      description="Every one passed."
      [ -z "$missing" ] || description="Merged without $missing: its service is down."
      ask gh api "repos/$REPO/statuses/$TIP" -f state=success -f context="Outside checks" \
        -f description="$description" > /dev/null
      {
        echo "ready=true"
        echo "missing=$missing"
      } >> "$GITHUB_OUTPUT"
      exit 0
      ;;
    "failed: "*)
      # GitHub ends a job that no machine took. The care stage starts such a run
      # again, so the queue goes on waiting for it.
      if REPO="$REPO" CHECKS="$checks" bash "$here/machine-failure.sh"; then
        sleep "${WAIT:-60}"
        continue
      fi
      echo "::error::Not merged: required checks failed: ${readiness#failed: }"
      exit 1
      ;;
    "rerun: "*)
      for run in ${readiness#rerun: }; do
        echo "Running workflow run $run again: its required checks failed before this turn."
        # When GitHub did start it and only the answer was lost, the checks say so at the next
        # look. When it did not, they still say failed, and the turn ends.
        ask gh run rerun "$run" --failed --repo "$REPO" || echo "::warning::GitHub did not confirm it."
      done
      rerun=true
      ;;
    "reopen: "*)
      reopened=$((reopened + 1))
      asked="$(date -u +%Y-%m-%dT%H:%M:%SZ)"
      if [ "$AUTHOR" = app/dependabot ]; then
        echo "Never reported: ${readiness#reopen: }. Close and reopen the pull request by hand if it stays so."
      else
        echo "Reopening the pull request: these checks never reported: ${readiness#reopen: }"
        GH_TOKEN="$BOT_TOKEN" bash "$here/reopen.sh" "$REPO" "$PULL_REQUEST"
      fi
      ;;
  esac
  sleep "${WAIT:-20}"
done
