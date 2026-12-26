#!/bin/sh
# What the scripts of this folder share. They run inside a container without a network:
#
#   /in     the new packages, read only
#   /repo   the repository as it is published, which gets the new packages and new indexes
#   /keys   openpgp.secret and openpgp.public, alpine.secret and alpine.public, as each needs
#
# The keys are those of the project, or test keys made for one run: the code is the same.
set -eu

fingerprint=''

fail() {
    echo "::error::$1" >&2
    exit 1
}

# Imports the signing key into a home of its own, and puts its fingerprint in $fingerprint.
use_openpgp() {
    GNUPGHOME="$(mktemp -d)"
    export GNUPGHOME
    gpg --batch --quiet --import /keys/openpgp.secret 2>/dev/null ||
        fail "The OpenPGP signing key cannot be read."
    fingerprint="$(gpg --batch --list-secret-keys --with-colons | awk -F: '$1 == "fpr" { print $10; exit }')"
}

sign() {
    gpg --batch --yes --quiet --pinentry-mode loopback --passphrase '' \
        --local-user "$fingerprint" "$@" 2>/dev/null || fail "The OpenPGP key cannot sign."
}

# Copies a new package into the repository. One that is there already must be the same, because
# people have installed it: "$3" compares the two. Fails with 1 when it was there.
add_package() {
    if [ -f "$2" ]; then
        "$3" "$1" "$2" || fail "$(basename "$1") is published already, with other content."
        return 1
    fi
    mkdir -p "$(dirname "$2")"
    cp "$1" "$2"
}

same_file() {
    cmp -s "$1" "$2"
}
