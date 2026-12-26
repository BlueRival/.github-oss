#!/usr/bin/env bash
# Writes SHA256SUMS, the checksum of every file in the folder, and SHA256SUMS.asc, its detached
# OpenPGP signature. SIGNING_KEY is the secret signing key, armored and without a passphrase.
# FINGERPRINT is the fingerprint of the primary key, from the settings: a signature of any other
# key stops the release. The key is never printed, and never outlives this script.
# Usage: sign-checksums.sh <folder>
set -euo pipefail

folder="${1:?the folder}"
want="${FINGERPRINT:?}"

fail() {
  echo "::error::Not signed: $1" >&2
  exit 1
}

[ -n "${SIGNING_KEY:-}" ] ||
  fail "the environment \"publish\" has no secret SIGNING_OPENPGP_SUBKEY, or release.yml does not pass it on."

cd "$folder"
files=(*)
for file in "${files[@]}"; do
  [ -f "$file" ] || fail "$file is not a file, and a release holds only files."
done

# The home that signs holds the secret key. The home that checks holds only the public key.
work="$(mktemp -d)"
mkdir -m 700 "$work/sign" "$work/check"
check=(gpg --homedir "$work/check" --batch --quiet --no-autostart)
# Signing needs the agent of gpg. It is stopped before its folder is removed.
sign=(gpg --homedir "$work/sign" --batch --quiet)
trap 'gpgconf --homedir "$work/sign" --kill gpg-agent > /dev/null 2>&1 || true; rm -rf "$work"' EXIT

printf '%s\n' "$SIGNING_KEY" | "${sign[@]}" --import > /dev/null 2>&1 ||
  fail "SIGNING_OPENPGP_SUBKEY holds no OpenPGP key."
grep -q "^fpr:*$want:" <<< "$("${sign[@]}" --with-colons --list-secret-keys)" ||
  fail "the key in SIGNING_OPENPGP_SUBKEY is not $want."

# The same order on every system.
printf '%s\n' "${files[@]}" | LC_ALL=C sort | while IFS= read -r file; do
  shasum -a 256 -- "$file"
done > "$work/SHA256SUMS"
"${sign[@]}" --pinentry-mode loopback --passphrase '' --local-user "$want" \
  --armor --detach-sign --output "$work/SHA256SUMS.asc" "$work/SHA256SUMS" 2> /dev/null ||
  fail "the key $want cannot sign."

"${sign[@]}" --export "$want" | "${check[@]}" --import > /dev/null 2>&1
# The last field of VALIDSIG is the fingerprint of the primary key, also when a subkey signed.
got="$("${check[@]}" --status-fd 1 --verify "$work/SHA256SUMS.asc" "$work/SHA256SUMS" 2> /dev/null |
  awk '$2 == "VALIDSIG" { print $NF }')"
[ "$got" = "$want" ] || fail "the signature is not one of $want."

mv "$work/SHA256SUMS" "$work/SHA256SUMS.asc" .
echo "SHA256SUMS of ${#files[@]} files, signed by $want"
