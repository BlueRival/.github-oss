#!/bin/sh
# Installs from a repository that scripts/freebsd-repository.mts signed, with the real pkg. It
# runs on FreeBSD only, and changes the machine it runs on: .github/pipeline.json runs it in a
# virtual machine.
set -eu
[ "$(uname -s)" = FreeBSD ] || { echo "This test runs on FreeBSD." >&2; exit 1; }
scripts="$(cd "$(dirname "$0")/../scripts" && pwd)"
work="$(mktemp -d)"
cd "$work"

fail() {
    echo "FAIL: $1" >&2
    exit 1
}

# The package "oss-sample" with the version, and its unsigned catalog, as a build makes them.
build() {
    mkdir -p "root-$1/usr/local/share/oss-sample" "built-$1/All"
    echo "$1" > "root-$1/usr/local/share/oss-sample/text"
    cat > "manifest-$1" <<END
name: oss-sample
version: "$1"
origin: misc/oss-sample
comment: Sample
desc: Sample
maintainer: test@example.invalid
www: https://example.invalid
prefix: /usr/local
END
    echo share/oss-sample/text > plist
    pkg create -M "manifest-$1" -p plist -r "root-$1" -o "built-$1/All"
    pkg repo "built-$1"
}

# Installs from the repository, trusting only ours.pub, and checks which version it got.
install_from() {
    mkdir -p conf
    printf 'sample: { url: "file://%s", signature_type: "pubkey", pubkey: "%s/ours.pub", enabled: yes }\n' \
        "$work/$1" "$work" > conf/sample.conf
    pkg -o REPOS_DIR="$work/conf" update -f -r sample &&
        pkg -o REPOS_DIR="$work/conf" install -y -r sample oss-sample
}

for key in ours other; do
    openssl genrsa -out "$key.secret" 3072 2>/dev/null
    openssl rsa -in "$key.secret" -pubout -out "$key.pub" 2>/dev/null
done
build 1.0
build 1.1
abi="$(node "$scripts/freebsd-repository.mts" abi built-1.0)"
[ "$abi" = "$(pkg config ABI)" ] || fail "the catalog is for $abi"

node "$scripts/freebsd-repository.mts" sign built-1.0 other-repository other.secret
if install_from other-repository; then fail "pkg took a repository that is signed with another key"; fi
echo "ok   refused: another key"

node "$scripts/freebsd-repository.mts" sign built-1.0 repository ours.secret
install_from repository || fail "pkg refused the repository"
[ "$(cat /usr/local/share/oss-sample/text)" = 1.0 ] || fail "1.0 is not installed"
echo "ok   installed: 1.0"

node "$scripts/freebsd-repository.mts" sign built-1.1 repository ours.secret
install_from repository || fail "pkg refused the next release"
[ "$(cat /usr/local/share/oss-sample/text)" = 1.1 ] || fail "1.1 is not installed"
[ "$(pkg -o REPOS_DIR="$work/conf" search -U -r sample -q oss-sample | wc -l | tr -d ' ')" = 2 ] ||
    fail "the older version is gone from the catalog"
echo "ok   updated: 1.1, and 1.0 is still there"
pkg delete -y oss-sample
