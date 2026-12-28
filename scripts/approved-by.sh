#!/usr/bin/env bash
# Prints the owner or release manager whose approval lets a pull request into the queue, or
# nothing when nobody who may approve it approved its head commit. Every approval there is goes
# in, each with the commit it was given on. Which one counts is decided by admission-rules.mts.
#
# REPO, PULL_REQUEST, HEAD, FORK, BRANCH and BASE_BRANCH say which pull request, and
# PULL_REQUEST_FILE holds it as `gh pr view` prints it. EVENT, ACTOR, RANG_BY and APPROVED_ON say
# what started this turn, STABLE whether it is to release 1.0.0, and BOT_NAME names the release bot.
set -euo pipefail

here="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
# shellcheck source=scripts/github.sh
source "$here/github.sh"

# GitHub counts the role maintain as write in "permission", and names it in "role_name". An
# account that GitHub does not find has no role. No answer at all ends the script: it says
# nothing about the role.
role_of() {
  local role status=0
  role="$(ask gh api "repos/$REPO/collaborators/$1/permission" \
    --jq 'if .permission == "admin" then "admin" else .role_name end')" || status=$?
  case "$status" in
    0) echo "$role" ;;
    44) echo none ;;
    *) return 1 ;;
  esac
}

approvals='[]'
add() {
  local role
  role="$(role_of "$1")"
  approvals="$(jq -c --arg login "$1" --arg role "$role" --arg commit "$2" --arg by "$3" \
    '. + [{login: $login, role: $role, commit: $commit, by: $by}]' <<< "$approvals")"
}

case "$EVENT" in
  # Started by hand, by this person.
  workflow_dispatch) add "$ACTOR" "$HEAD" hand ;;
  # The label approves for whoever added "release" last, while it is on.
  workflow_run)
    on="$(jq -r 'any(.labels[]; .name == "release")' "$PULL_REQUEST_FILE")"
    if [ "$RANG_BY" = pull_request ] && [ "$on" = true ]; then
      labelers="$(ask gh api "repos/$REPO/issues/$PULL_REQUEST/events" --paginate \
        --jq '.[] | select(.event == "labeled" and .label.name == "release") | .actor.login')"
      labeler="$(tail -n 1 <<< "$labelers")"
      if [ -n "$labeler" ]; then add "$labeler" "$APPROVED_ON" label; fi
    fi
    ;;
esac
# Only the admin who asks for 1.0.0 approves it: a review was given to the change, and anyone
# with the write role may start this workflow.
if [ "$STABLE" != true ]; then
  reviews="$(ask gh api "repos/$REPO/pulls/$PULL_REQUEST/reviews" --paginate \
    --jq '.[] | select(.state == "APPROVED") | .user.login + " " + .commit_id')"
  while read -r user commit; do
    if [ -n "$user" ]; then add "$user" "$commit" review; fi
  done <<< "$reviews"
fi

# What tells an approved update from any other pull request. Only a pull request that the bot
# labeled needs it. The settings are those of the target branch.
if jq -e --arg bot "$BOT_NAME" 'any(.[]; .by == "label" and .login == $bot)' <<< "$approvals" > /dev/null; then
  AUTHOR="$(ask gh api "repos/$REPO/pulls/$PULL_REQUEST" --jq .user.login)"
  settings="$(ask gh api "repos/$REPO/contents/.github/pipeline.json?ref=$BASE_BRANCH" \
    -H 'Accept: application/vnd.github.raw+json')"
  APPROVED_UPDATES="$(node "$here/settings.mts" <<< "$settings" | sed -n 's/^approved_updates=//p')"
  # GitHub may list a push some seconds late.
  for attempt in 1 2 3 4 5 6; do
    push="$(ask gh api --method GET "repos/$REPO/activity" \
      -f ref="refs/heads/$BRANCH" -F per_page=1 --jq '.[0] | "\(.actor.login) \(.after)"')"
    read -r PUSHER PUSHED <<< "$push"
    [ "$PUSHED" != "$HEAD" ] || break
    echo "Attempt $attempt: GitHub does not list the push of $HEAD yet." >&2
    sleep "${WAIT:-10}"
  done
  export AUTHOR APPROVED_UPDATES PUSHER PUSHED
fi
AUTHOR_ROLE=''
if [ "$FORK" = true ]; then
  AUTHOR_ROLE="$(role_of "$(jq -r .author.login "$PULL_REQUEST_FILE")")"
fi
export AUTHOR_ROLE
APPROVALS="$approvals" node "$here/admission.mts"
