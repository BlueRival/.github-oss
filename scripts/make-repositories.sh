#!/usr/bin/env bash
# Makes the signed package repositories of a project from what its build made. It runs none of
# the project's code.
#
#   make-repositories.sh <folder of the build> <folder of the repositories> <folder of the secret keys>
#
# The build made, for each program:   <program>/deb/*.deb
#                                     <program>/rpm/*.rpm
#                                     <program>/apk/<CPU type>/*.apk
#                                     <program>/freebsd/<any name>/, one for each system and CPU
#                                       type, as "pkg repo" makes it: All/*.pkg and the catalog
# and in pages/ the files that belong to no program, such as the public keys and a setup script.
# The repositories are at <program>/apt, rpm, alpine and freebsd/<ABI>. The folder may hold the published ones,
# which then get the new packages. Afterwards <folder of the repositories>.pages lists the pages.
#
# NAME, OPENPGP, ALPINE and SIGN come from the setting "packages": the name that apt shows, the
# paths of the two public keys in the pages, and the pages to sign, as JSON.
set -euo pipefail

built="${1:?the folder of the build}"
repositories="${2:?the folder of the repositories}"
secret="${3:?the folder of the secret keys}"
: "${NAME:?}" "${OPENPGP:?}" "${ALPINE:?}" "${SIGN:?}"
here="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"

fail() {
  echo "::error::Not signed. $1" >&2
  exit 1
}

work="$(mktemp -d)"
trap 'gpgconf --homedir "$work/sign" --kill gpg-agent > /dev/null 2>&1 || true; rm -rf "${work:?}"' EXIT
mkdir -m 700 "$work/sign" "$work/check" "$work/keys"
sign=(gpg --homedir "$work/sign" --batch --quiet)
check=(gpg --homedir "$work/check" --batch --quiet --no-autostart)

# The keys belong to the public ones that people install. With any other key, every signature
# would be good here and refused by everyone.
for page in "$OPENPGP" "$ALPINE"; do
  [ -f "$built/pages/$page" ] || fail "The build made no pages/$page, which the settings name as a public key."
done
fingerprint() { awk -F: '$1 == "fpr" { print $10; exit }'; }
"${sign[@]}" --import "$secret/openpgp.secret" > /dev/null 2>&1 || fail "The OpenPGP key cannot be read."
"${check[@]}" --import "$built/pages/$OPENPGP" > /dev/null 2>&1 || fail "pages/$OPENPGP is no OpenPGP key."
ours="$("${sign[@]}" --with-colons --list-secret-keys | fingerprint)"
theirs="$("${check[@]}" --with-colons --list-keys | fingerprint)"
[ "$ours" = "$theirs" ] || fail "The OpenPGP key is not the one of pages/$OPENPGP."
openssl rsa -in "$secret/alpine.secret" -pubout -out "$work/keys/alpine.public" 2> /dev/null ||
  fail "The Alpine key cannot be read."
cmp -s "$work/keys/alpine.public" "$built/pages/$ALPINE" || fail "The Alpine key is not the one of pages/$ALPINE."
cp "$secret/openpgp.secret" "$secret/alpine.secret" "$work/keys/"
cp "$built/pages/$OPENPGP" "$work/keys/openpgp.public"

# Whether each package of the program is in its repositories already. An Alpine and a FreeBSD
# package have the same name on every CPU type, so those are looked for in their own folder.
published() {
  local file abi found=''
  for file in "$1"deb/*.deb "$1"rpm/*.rpm "$1"apk/*/*.apk "$1"freebsd/*/All/*.pkg; do
    [ -f "$file" ] || continue
    found=yes
    case "$file" in
      *.deb) [ -n "$(find "$2/apt" -name "${file##*/}" 2> /dev/null)" ] || return 1 ;;
      *.rpm) [ -n "$(find "$2/rpm" -name "${file##*/}" 2> /dev/null)" ] || return 1 ;;
      *.apk) [ -f "$2/alpine/$(basename "$(dirname "$file")")/${file##*/}" ] || return 1 ;;
      *)
        abi="$(node "$here/freebsd-repository.mts" abi "${file%/All/*}")"
        [ -f "$2/freebsd/$abi/All/${file##*/}" ] || return 1
        ;;
    esac
  done
  [ -n "$found" ]
}

mkdir -p "$repositories"
for folder in "$built"/*/; do
  program="$(basename "$folder")"
  [ "$program" != pages ] || continue
  for kind in "$folder"*; do
    case "${kind##*/}" in
      deb | rpm | apk | freebsd) ;;
      *) fail "$program/${kind##*/} is no kind of package: deb, rpm, apk or freebsd." ;;
    esac
  done
  if published "$folder" "$repositories/$program"; then
    echo "::notice::$program is left out: its packages are published already."
    continue
  fi
  for pair in deb:apt rpm:rpm apk:alpine; do
    [ -d "$folder${pair%:*}" ] || continue
    target="$repositories/$program/${pair#*:}"
    mkdir -p "$target"
    kind="${pair%:*}"
    [ "$kind" != deb ] || kind=apt
    echo "$program:"
    NAME="$NAME" KEY_NAME="$(basename "$ALPINE" .pub)" \
      bash "$here/package-repository.sh" "$kind" "$folder${pair%:*}" "$target" "$work/keys"
  done
  for catalog in "$folder"freebsd/*/; do
    [ -d "$catalog" ] || continue
    abi="$(node "$here/freebsd-repository.mts" abi "$catalog")"
    mkdir -p "$repositories/$program/freebsd/$abi"
    echo "$program:"
    node "$here/freebsd-repository.mts" sign "$catalog" "$repositories/$program/freebsd/$abi" "$work/keys/alpine.secret"
  done
done

# The pages, and next to each one to sign its signed copy, <page>.asc.
cp -R "$built/pages/." "$repositories/"
(cd "$built/pages" && find . -type f | sed 's|^\./||') > "$repositories.pages"
while IFS= read -r page; do
  [ -f "$built/pages/$page" ] || fail "The build made no pages/$page, which the settings want signed."
  "${sign[@]}" --yes --pinentry-mode loopback --passphrase '' --local-user "$ours" \
    --clearsign --output "$repositories/$page.asc" "$built/pages/$page" 2> /dev/null ||
    fail "$page cannot be signed."
  # A space at the end of a line is not part of what is signed, so the copy would differ.
  if ! "${check[@]}" --yes --output "$work/page" --decrypt "$repositories/$page.asc" 2> /dev/null ||
    ! cmp -s "$work/page" "$built/pages/$page"; then
    fail "The signed copy of $page differs from it. Is there a space at the end of a line?"
  fi
  echo "$page.asc" >> "$repositories.pages"
done < <(jq -r '.[]' <<< "$SIGN")
echo "Signed the repositories with $ours."
