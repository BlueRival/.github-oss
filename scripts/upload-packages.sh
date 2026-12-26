#!/usr/bin/env bash
# Sends package repositories so that a reader never sees an index that names a missing file:
# first the packages, then the index files, and last the files that name those. An upload that
# stops halfway leaves the last release working.
#
#   upload-packages.sh <folder with everything that must be there after> <where>
#
# <where> is a folder as rsync takes it. For one on another machine, RSYNC_RSH is the ssh command.
# PAGES: see upload-stages.mts.
set -euo pipefail

release="${1:?the folder of the release}"
where="${2:?where it goes}"
here="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
work="$(mktemp -d)"
trap 'rm -rf "${work:?}"' EXIT

# What is there now, read again: the plan holds only for exactly that.
mkdir "$work/published"
# Everyone may read what is made below, whatever the machine is set to.
umask 022
rsync -rlp "${where%/}/" "$work/published/"
node "$here/upload-stages.mts" "$work/published" "$release" "$work/stages"

# By content, because the times of the files say nothing: they are made again for every release.
send=(rsync -rlpc --delay-updates)
"${send[@]}" "$work/stages/1/" "${where%/}/"
"${send[@]}" "$work/stages/2/" "${where%/}/"
"${send[@]}" --delete-after "$work/stages/3/" "${where%/}/"
echo "Uploaded."
