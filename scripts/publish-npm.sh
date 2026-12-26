#!/usr/bin/env bash
# Publishes the npm packages of a release, the main one first. The others may depend on it, and
# npm does not show uploads in their order, so each is published only once npm shows the one
# before it: nobody can install a package whose dependency is missing. Ends once npm shows them
# all, because the next release needs this one. What npm shows already is left out, so a release
# that stopped halfway can run again. Publishes nothing when a file is not what it should be.
#
#   publish-npm.sh <folder of the .tgz files> <main package> <version> <npm tag>
set -euo pipefail
folder="${1:?the folder of the packages}"
main="${2:?the name of the main package}"
version="${3:?the version}"
tag="${4:?the npm tag}"

shown() { npm view "$1@$version" version --prefer-online > /dev/null 2>&1; }

names=() files=()
first=''
for file in "$folder"/*.tgz; do
  manifest="$(tar -xzOf "$file" package/package.json)"
  name="$(jq -r .name <<< "$manifest")"
  held="$(jq -r .version <<< "$manifest")"
  if [ "$held" != "$version" ]; then
    echo "::error::$name has version $held, and the release is $version. Nothing was published."
    exit 1
  fi
  if [ "$name" = "$main" ]; then
    first="$file"
  else
    names+=("$name") files+=("$file")
  fi
done
if [ -z "$first" ]; then
  echo "::error::No file holds the package $main. Nothing was published."
  exit 1
fi

publish() {
  if shown "$1"; then
    echo "$1@$version is on npm already."
    return
  fi
  npm publish --ignore-scripts --tag "$tag" "$2"
  until shown "$1"; do sleep "${WAIT:-15}"; done
  echo "npm shows $1@$version."
}

publish "$main" "$first"
for index in "${!names[@]}"; do
  publish "${names[$index]}" "${files[$index]}"
done
