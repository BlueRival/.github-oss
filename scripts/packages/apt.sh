#!/bin/sh
# Makes the signed apt repository in /repo from the .deb files in /in. NAME is the name that apt
# shows as the origin. Each package is at pool/<first letter>/<package>/.
set -eu
# shellcheck source=scripts/packages/lib.sh
. "$(dirname "$0")/lib.sh"
: "${NAME:?}"
use_openpgp

for deb in /in/*.deb; do
    [ -f "$deb" ] || continue
    file="$(basename "$deb")"
    package="${file%%_*}"
    letter="$(printf '%.1s' "$package")"
    add_package "$deb" "/repo/pool/$letter/$package/$file" same_file || true
done

cd /repo
[ -d pool ] || fail "There is no .deb package, neither new nor published."
rm -rf dists/stable
for arch in amd64 arm64; do
    folder="dists/stable/main/binary-$arch"
    mkdir -p "$folder"
    apt-ftparchive --arch "$arch" packages pool > "$folder/Packages"
    gzip -n -9 -c "$folder/Packages" > "$folder/Packages.gz"
    # The same files by their checksum. apt asks for the strongest one that the Release file lists,
    # and gets the files that belong to that Release file, also while a new release is on its way.
    mkdir -p "$folder/by-hash/SHA256" "$folder/by-hash/SHA512"
    for index in "$folder/Packages" "$folder/Packages.gz"; do
        cp "$index" "$folder/by-hash/SHA256/$(sha256sum "$index" | cut -d' ' -f1)"
        cp "$index" "$folder/by-hash/SHA512/$(sha512sum "$index" | cut -d' ' -f1)"
    done
done
# Written outside the folder first, because the list would hold itself.
release="$(mktemp)"
apt-ftparchive \
    -o APT::FTPArchive::Release::Origin="$NAME" \
    -o APT::FTPArchive::Release::Label="$NAME" \
    -o APT::FTPArchive::Release::Suite=stable \
    -o APT::FTPArchive::Release::Codename=stable \
    -o APT::FTPArchive::Release::Architectures="amd64 arm64" \
    -o APT::FTPArchive::Release::Components=main \
    -o APT::FTPArchive::Release::Acquire-By-Hash=yes \
    release dists/stable > "$release"
cp "$release" dists/stable/Release
chmod 644 dists/stable/Release
sign --armor --detach-sign --output dists/stable/Release.gpg dists/stable/Release
sign --clearsign --output dists/stable/InRelease dists/stable/Release
echo "apt: $(find pool -name '*.deb' | wc -l | tr -d ' ') packages"
