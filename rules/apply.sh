#!/usr/bin/env bash
# Applies the rule sets of this folder to a repository. A rule set there with the same name is
# replaced, and every other one stays as it is. An admin of the repository runs this with their
# own login: no workflow may change the rules it works under.
#
#   rules/apply.sh <owner/repository> <id of the release bot's app>
set -euo pipefail

repository="${1:?owner/repository}"
bot="${2:?the id of the app of the release bot}"
here="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"

existing="$(gh api "repos/$repository/rulesets" --paginate --jq '.[] | [.id, .name] | @tsv')"
for file in "$here"/*.json; do
  name="$(jq -r .name "$file")"
  id="$(awk -F '\t' -v name="$name" '$2 == name { print $1 }' <<< "$existing")"
  body="$(jq --argjson bot "$bot" '.bypass_actors |= map(.actor_id = $bot)' "$file")"
  if [ -n "$id" ]; then
    gh api --method PUT "repos/$repository/rulesets/$id" --input - <<< "$body" > /dev/null
    echo "Replaced: $name"
  else
    gh api --method POST "repos/$repository/rulesets" --input - <<< "$body" > /dev/null
    echo "Made: $name"
  fi
done
