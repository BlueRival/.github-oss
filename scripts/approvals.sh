# shellcheck shell=bash
# For the scripts that read who approved a pull request. It reads REPO, and it needs ask() of
# github.sh. It runs nothing by itself.

# What happened last to the label "release" on a pull request, and who did it, such as
# "labeled ada" or "unlabeled ada". Prints nothing when it was never on.
last_label() {
  local events
  events="$(ask gh api "repos/$REPO/issues/$1/events?per_page=100" --paginate \
    --jq '.[] | select((.event == "labeled" or .event == "unlabeled") and .label.name == "release")
      | .event + " " + .actor.login')"
  tail -n 1 <<< "$events"
}

# The approving reviews of a pull request, each as the login and the commit it was given on. A
# review that was dismissed is no longer one of them.
approving_reviews() {
  ask gh api "repos/$REPO/pulls/$1/reviews?per_page=100" --paginate \
    --jq '.[] | select(.state == "APPROVED") | .user.login + " " + .commit_id'
}
