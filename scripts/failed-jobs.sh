#!/usr/bin/env bash
# Prints the failed jobs of a run as JSON, each with its name and GitHub's messages about it.
# The jobs named Passed are left out: they fail because another job did.
# Usage: failed-jobs.sh <run> <attempt>, with REPO and GH_TOKEN set.
set -euo pipefail

here="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
# shellcheck source=scripts/github.sh
source "$here/github.sh"

run="${1:?the run}"
attempt="${2:?the attempt}"
failed="$(ask gh api "repos/${REPO:?}/actions/runs/$run/attempts/$attempt/jobs" --paginate \
  --jq '.jobs[] | select(.conclusion == "failure" or .conclusion == "cancelled") |
    select(.name | test("(^|/ )Passed$") | not) | [.name, .check_run_url] | @tsv')"
# A message can hold the whole output of a test, and a job can leave many. The decision reads how
# a message starts, so each is cut, and only a few are kept: first the one that says GitHub found
# no runner, which rerun-rules.mts looks for.
lost='The job was not acquired by Runner'
jobs='[]'
while IFS=$'\t' read -r name url; do
  [ -n "$name" ] || continue
  annotations="$(ask gh api "${url#https://api.github.com/}/annotations" --paginate \
    --jq '.[].message // "" | .[0:100] | @json' | jq -sc 'unique | sort_by(startswith($lost) | not) | .[0:10]' --arg lost "$lost")"
  jobs="$(jq -c --arg name "$name" --argjson annotations "$annotations" \
    '. + [{name: $name, annotations: $annotations}]' <<< "$jobs")"
done <<< "$failed"
printf '%s\n' "$jobs"
