#!/usr/bin/env bash
# Runs a command that uses rsync with the upload key of the project. The key is in a file only
# while the command runs, and only the named machine is trusted.
#
#   with-upload-key.sh <user>@<machine>:<port> <command> [argument ...]
#
# UPLOAD_KEY is the secret SSH key and KNOWN_HOSTS the lines of the machine for known_hosts. In the
# arguments, @WHERE@ becomes the address as rsync takes it.
set -euo pipefail

to="${1:?<user>@<machine>:<port>}"
shift
[ "$#" -gt 0 ] || { echo "::error::No command." >&2; exit 1; }
for each in UPLOAD_KEY KNOWN_HOSTS; do
  if [ -z "${!each:-}" ]; then
    echo "::error::$each is empty. The environment \"publish\" needs the secret UPLOAD_SSH_KEY and the variable UPLOAD_KNOWN_HOSTS, and release.yml passes the secret on." >&2
    exit 1
  fi
done

work="$(mktemp -d)"
trap 'rm -rf "${work:?}"' EXIT
(umask 077 && printf '%s\n' "$UPLOAD_KEY" > "$work/key")
printf '%s\n' "$KNOWN_HOSTS" > "$work/known"
unset UPLOAD_KEY

RSYNC_RSH="ssh -F /dev/null -p ${to##*:} -i $work/key -o IdentitiesOnly=yes -o IdentityAgent=none"
RSYNC_RSH="$RSYNC_RSH -o BatchMode=yes -o StrictHostKeyChecking=yes -o UserKnownHostsFile=$work/known"
export RSYNC_RSH
"${@//@WHERE@/${to%:*}:/}"
