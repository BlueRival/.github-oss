#!/usr/bin/env bash
# Closes a pull request and opens it again, so that every app that reads it reads its last
# commit again. It is never left closed because one request failed.
#
#   reopen.sh <owner/repo> <number>
set -euo pipefail
repo="${1:?the repository}"
number="${2:?the number of the pull request}"
if ! gh pr close "$number" --repo "$repo"; then
  echo "Not closed, so there is nothing to reopen."
  exit 0
fi
for _ in 1 2 3 4 5; do
  if gh pr reopen "$number" --repo "$repo"; then
    exit 0
  fi
  sleep "${WAIT:-10}"
done
echo "::error::Pull request $number is closed and could not be reopened: reopen it, and approve it again."
exit 1
