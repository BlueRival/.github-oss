#!/usr/bin/env bash
# Makes or extends one signed package repository, in a container without a network. The images are
# named by their content, so nothing else ever sees a key.
#
#   package-repository.sh <apt|rpm|apk> <folder of new packages> <repository> <folder of keys>
#
# apt needs NAME, and apk needs KEY_NAME: see scripts/packages.
set -euo pipefail

kind="${1:?apt, rpm or apk}"
packages="$(realpath "${2:?the folder of new packages}")"
repository="$(realpath "${3:?the repository}")"
keys="$(realpath "${4:?the folder of keys}")"
here="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"

case "$kind" in
  apt) image=ghcr.io/splicefs/go:v1@sha256:a54a3cae81917d603187b20644320cc05ed3d22c7522da0b604676f4504d0324 ;;
  rpm) image=ghcr.io/splicefs/rpm-build:v1@sha256:b9598bd2e6f2a6cb9b5c98d22606d49ac646cd0871475e9acfd1ceb63f59fa02 ;;
  apk) image=ghcr.io/splicefs/apk-build:v1@sha256:eabd15660e6a9a0ffc81cfe276fef79f899fe158dba72ee79f486e7381fe5611 ;;
  *)
    echo "::error::\"$kind\" is not a kind of repository: apt, rpm or apk." >&2
    exit 1
    ;;
esac

docker run --rm --network none --user "$(id -u):$(id -g)" -e HOME=/tmp \
  -e "NAME=${NAME:-}" -e "KEY_NAME=${KEY_NAME:-}" \
  -v "$here/packages:/scripts:ro" -v "$packages:/in:ro" -v "$repository:/repo" -v "$keys:/keys:ro" \
  "$image" sh "/scripts/$kind.sh"
