#!/usr/bin/env bash
# Prints the failed jobs of a run as JSON, each with its name and GitHub's messages about it.
# The jobs named Passed are left out: they fail because another job did.
# Usage: failed-jobs.sh <run> <attempt>, with REPO and GH_TOKEN set.
set -euo pipefail

run="${1:?the run}"
attempt="${2:?the attempt}"
failed="$(gh api "repos/${REPO:?}/actions/runs/$run/attempts/$attempt/jobs" --paginate \
  --jq '.jobs[] | select(.conclusion == "failure" or .conclusion == "cancelled") |
    select(.name | test("(^|/ )Passed$") | not) | [.name, .check_run_url] | @tsv')"
jobs='[]'
while IFS=$'\t' read -r name url; do
  [ -n "$name" ] || continue
  annotations="$(gh api "${url#https://api.github.com/}/annotations" --paginate --jq '[.[].message]' | jq -s 'add // []')"
  jobs="$(jq -c --arg name "$name" --argjson annotations "$annotations" \
    '. + [{name: $name, annotations: $annotations}]' <<< "$jobs")"
done <<< "$failed"
printf '%s\n' "$jobs"
