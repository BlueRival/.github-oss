#!/usr/bin/env bash
# Fails when the README in a packed npm package is over 50,000 bytes. npm keeps only the first
# 65,536 characters for the page of the package and drops the rest without a warning. The packed
# package is read, because that is the file npm gets.
#
#   readme-length.sh <folder of the .tgz files>
set -euo pipefail
folder="${1:?the folder of the packages}"
limit=50000

failed=0
packages=0
for file in "$folder"/*.tgz; do
  [ -e "$file" ] || continue
  packages=$((packages + 1))
  # npm takes the name in any case.
  readmes="$(tar -tzf "$file" | grep -iE '^package/readme(\.[a-z]+)?$' || true)"
  while IFS= read -r readme; do
    [ -n "$readme" ] || continue
    size="$(tar -xzOf "$file" "$readme" | wc -c | tr -d ' ')"
    if [ "$size" -gt "$limit" ]; then
      echo "::error::${readme#package/} in ${file##*/} has $size bytes, and the limit is $limit. npm keeps only the first 65,536 characters of a README and drops the rest without a warning."
      failed=1
    else
      echo "${readme#package/} in ${file##*/} has $size bytes. The limit is $limit."
    fi
  done <<< "$readmes"
done
if [ "$packages" = 0 ]; then
  echo "::error::The build made no .tgz file, and the project publishes to npm."
  exit 1
fi
exit "$failed"
