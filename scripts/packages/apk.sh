#!/bin/sh
# Makes the signed Alpine repositories in /repo, one folder for each CPU type, from the .apk files
# in /in/<CPU type>. KEY_NAME is the file name under which people install the public key: apk looks
# for the key by that name, which is in every signature.
set -eu
# shellcheck source=scripts/packages/lib.sh
. "$(dirname "$0")/lib.sh"
: "${KEY_NAME:?}"
work="$(mktemp -d)"
cp /keys/alpine.secret "$work/$KEY_NAME"
cp /keys/alpine.public "$work/$KEY_NAME.pub"
mkdir "$work/trusted"
cp /keys/alpine.public "$work/trusted/$KEY_NAME.pub"

# Prints every place in the file where a gzip stream may start.
marks() {
    xxd -p "$1" | tr -d '\n' | awk '{
        base = 0
        while ((at = index(substr($0, base + 1), "1f8b08")) > 0) {
            base += at
            if (base % 2 == 1) print (base - 1) / 2
        }
    }'
}

# An Alpine package is gzip streams one after another: a signature, the control part and the data.
# Prints where each ends. gzip says so itself: a cut that is a whole stream passes its test.
ends() {
    size="$(wc -c < "$1")"
    from=0
    while [ "$from" -lt "$size" ]; do
        for mark in $(marks "$1") "$size"; do
            [ "$mark" -gt "$from" ] || continue
            if tail -c +"$((from + 1))" "$1" | head -c "$((mark - from))" | gzip -t 2>/dev/null; then
                break
            fi
            mark=''
        done
        [ -n "$mark" ] || fail "$(basename "$1") is not an Alpine package."
        echo "$mark"
        from="$mark"
    done
}

# Prints the control part and the data of a package, without its signature, if it has one.
unsigned() {
    # shellcheck disable=SC2046 # one number for each stream
    set -- "$1" $(ends "$1")
    case "$#" in
        3) cat "$1" ;;
        4) tail -c +"$(($2 + 1))" "$1" ;;
        *) fail "$(basename "$1") is not an Alpine package." ;;
    esac
}

same_unsigned() {
    unsigned "$1" > "$work/new"
    unsigned "$2" > "$work/old"
    cmp -s "$work/new" "$work/old"
}

# The signature is one of the control part, which holds the checksum of the data.
sign_package() {
    unsigned "$1" > "$work/package"
    end="$(ends "$work/package" | head -n 1)"
    head -c "$end" "$work/package" > "$work/control"
    abuild-sign -q -k "$work/$KEY_NAME" -p "$work/$KEY_NAME.pub" "$work/control"
    { cat "$work/control"; tail -c +"$((end + 1))" "$work/package"; } > "$1"
}

for apk in /in/*/*.apk; do
    [ -f "$apk" ] || continue
    arch="$(basename "$(dirname "$apk")")"
    case "$arch" in
        x86_64 | aarch64) ;;
        *) fail "$(basename "$apk") is for \"$arch\". Only x86_64 and aarch64 have a repository." ;;
    esac
    target="/repo/$arch/$(basename "$apk")"
    if add_package "$apk" "$target" same_unsigned; then
        sign_package "$target"
    fi
done

found=''
for folder in /repo/x86_64 /repo/aarch64; do
    [ -d "$folder" ] || continue
    found=yes
    cd "$folder"
    rm -f APKINDEX.tar.gz
    apk --keys-dir "$work/trusted" index -q --rewrite-arch "$(basename "$folder")" -o APKINDEX.tar.gz ./*.apk
    abuild-sign -q -k "$work/$KEY_NAME" -p "$work/$KEY_NAME.pub" APKINDEX.tar.gz
    chmod 644 APKINDEX.tar.gz
    echo "apk $(basename "$folder"): $(find . -maxdepth 1 -name '*.apk' | wc -l | tr -d ' ') packages"
done
[ -n "$found" ] || fail "There is no .apk package, neither new nor published."
