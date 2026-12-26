#!/bin/sh
# Makes the signed rpm repositories in /repo, one folder for each CPU type, from the .rpm files
# in /in. Each package is signed, and so is each index.
set -eu
# shellcheck source=scripts/packages/lib.sh
. "$(dirname "$0")/lib.sh"
use_openpgp

# A signature changes the file, so a published package is compared by what it installs.
same_payload() {
    new="$(rpm -qp --qf '%{PAYLOADDIGEST}' "$1" 2>/dev/null)"
    [ -n "$new" ] && [ "$new" = "$(rpm -qp --qf '%{PAYLOADDIGEST}' "$2" 2>/dev/null)" ]
}

for rpm in /in/*.rpm; do
    [ -f "$rpm" ] || continue
    file="$(basename "$rpm")"
    arch="$(rpm -qp --qf '%{ARCH}' "$rpm" 2>/dev/null)"
    case "$arch" in
        x86_64 | aarch64) ;;
        *) fail "$file is for \"$arch\". Only x86_64 and aarch64 have a repository." ;;
    esac
    if add_package "$rpm" "/repo/$arch/$file" same_payload; then
        rpmsign --define "_gpg_name $fingerprint" --define "_gpg_path $GNUPGHOME" \
            --addsign "/repo/$arch/$file" < /dev/null > /dev/null 2>&1 || fail "$file cannot be signed."
    fi
done

found=''
for folder in /repo/x86_64 /repo/aarch64; do
    [ -d "$folder" ] || continue
    found=yes
    createrepo_c --quiet --update "$folder"
    sign --armor --detach-sign --output "$folder/repodata/repomd.xml.asc" "$folder/repodata/repomd.xml"
    cp /keys/openpgp.public "$folder/repodata/repomd.xml.key"
    echo "rpm $(basename "$folder"): $(find "$folder" -maxdepth 1 -name '*.rpm' | wc -l | tr -d ' ') packages"
done
[ -n "$found" ] || fail "There is no .rpm package, neither new nor published."
