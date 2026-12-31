#!/usr/bin/env bash
# Publishes the npm packages of a release, the main one first. The others may depend on it, and
# npm does not show uploads in their order, so each is published only once npm shows the one
# before it: nobody can install a package whose dependency is missing. Ends once npm has accepted
# the last one: nothing after that needs npm to show it. What npm shows already is left out, so a
# release that stopped halfway can run again. Publishes nothing when a file is not what it should be.
#
# npm can take an hour to show a version. After 90 minutes between two packages, this gives up, and
# Care runs the release again. The file of uploads names each package that was uploaded, also by an earlier try,
# because npm refuses the same version twice, whether it shows it or not.
#
#   publish-npm.sh <folder of the .tgz files> <main package> <version> <npm tag> <file of uploads>
set -euo pipefail
folder="${1:?the folder of the packages}"
main="${2:?the name of the main package}"
version="${3:?the version}"
tag="${4:?the npm tag}"
uploads="${5:?the file of uploads}"
touch "$uploads"

# Looks at npm in all, 15 seconds apart.
looks=360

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

# Uploads a package, unless npm has it.
publish() {
  if shown "$1"; then
    echo "$1@$version is on npm already."
    return
  fi
  if grep -Fxq "$1@$version" "$uploads"; then
    echo "$1@$version was uploaded before."
  else
    npm publish --ignore-scripts --tag "$tag" "$2"
    echo "$1@$version" >> "$uploads"
    echo "npm accepted $1@$version."
  fi
}

# Waits until npm shows a package.
wait_for() {
  until shown "$1"; do
    looks=$((looks - 1))
    if [ "$looks" -le 0 ]; then
      # rerun-rules.mts reads how this starts.
      echo "::error::npm does not show $1@$version yet, 90 minutes after this release began to wait."
      exit 1
    fi
    sleep "${WAIT:-15}"
  done
  echo "npm shows $1@$version."
}

publish "$main" "$first"
before="$main"
for index in "${!names[@]}"; do
  wait_for "$before"
  before="${names[$index]}"
  publish "${names[$index]}" "${files[$index]}"
done
