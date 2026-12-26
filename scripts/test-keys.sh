#!/usr/bin/env bash
# Makes keys that only this run knows, and puts their public halves where the built pages have the
# real ones. So test repositories are signed and installed exactly as the real ones are.
#
#   test-keys.sh <folder of the build> <new folder for the secret keys>
#
# OPENPGP and ALPINE are the paths of the public keys in the pages, from the settings.
set -euo pipefail

built="${1:?the folder of the build}"
keys="${2:?a new folder for the secret keys}"
: "${OPENPGP:?}" "${ALPINE:?}"

umask 077
mkdir "$keys"
home="$(mktemp -d)"
trap 'gpgconf --homedir "$home" --kill gpg-agent > /dev/null 2>&1 || true; rm -rf "${home:?}"' EXIT
free=(gpg --homedir "$home" --batch --quiet --pinentry-mode loopback --passphrase '')

"${free[@]}" --quick-gen-key 'Test key of one run <test@example.invalid>' rsa3072 cert never 2> /dev/null
print="$(gpg --homedir "$home" --batch --with-colons --list-keys 2> /dev/null | awk -F: '$1 == "fpr" { print $10; exit }')"
"${free[@]}" --quick-add-key "$print" rsa3072 sign never 2> /dev/null
"${free[@]}" --armor --export-secret-subkeys "$print" > "$keys/openpgp.secret"
openssl genrsa -out "$keys/alpine.secret" 3072 2> /dev/null

umask 022
mkdir -p "$(dirname "$built/pages/$OPENPGP")" "$(dirname "$built/pages/$ALPINE")"
gpg --homedir "$home" --batch --yes --armor --export "$print" > "$built/pages/$OPENPGP"
openssl rsa -in "$keys/alpine.secret" -pubout -out "$built/pages/$ALPINE" 2> /dev/null
echo "Made test keys. Nothing signed with them is ever published."
