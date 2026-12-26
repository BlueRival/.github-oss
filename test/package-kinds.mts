// Real packages of each kind, and the package managers that install them, in the containers that a
// release uses. No container has a network.

import { spawnSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { userInfo } from 'node:os';
import { fileURLToPath } from 'node:url';

const REPOSITORY_SCRIPT = fileURLToPath(
  new URL('../scripts/package-repository.sh', import.meta.url),
);

export const KINDS = ['apt', 'rpm', 'apk'] as const;
export type Kind = (typeof KINDS)[number];

// The image of each kind, from the script itself, so the tests use what a release uses.
const IMAGES = new Map(
  [
    ...readFileSync(REPOSITORY_SCRIPT, 'utf8').matchAll(
      /^ {2}(?<kind>[a-z]+)\) image=(?<image>\S+) ;;$/gmu,
    ),
  ].map(({ groups }) => [groups?.['kind'], groups?.['image'] ?? '']),
);

export const KEY_NAME = 'sample.rsa';
const { uid, gid } = userInfo();
const US = `${String(uid)}:${String(gid)}`;

// Makes the package "sample" for this machine in /out. It installs one file with CONTENT.
export const MAKE: Readonly<Record<Kind, string>> = {
  apt: `
    arch="$(dpkg --print-architecture)"
    mkdir -p /tmp/p/DEBIAN /tmp/p/usr/share/sample
    echo "$CONTENT" > /tmp/p/usr/share/sample/text
    printf 'Package: sample\\nVersion: %s\\nArchitecture: %s\\nMaintainer: Test <test@example.invalid>\\nDescription: Sample\\n' \\
      "$VERSION" "$arch" > /tmp/p/DEBIAN/control
    dpkg-deb --root-owner-group --build /tmp/p "/out/sample_\${VERSION}_$arch.deb" > /dev/null`,
  rpm: `
    printf 'Name: sample\\nVersion: %s\\nRelease: 1\\nSummary: Sample\\nLicense: MIT\\n%%description\\nSample\\n%%install\\nmkdir -p %%{buildroot}/usr/share/sample\\necho "%s" > %%{buildroot}/usr/share/sample/text\\n%%files\\n/usr/share/sample/text\\n' \\
      "$VERSION" "$CONTENT" > /tmp/sample.spec
    rpmbuild --quiet -bb --define '_topdir /tmp/rpm' /tmp/sample.spec > /dev/null 2>&1
    cp /tmp/rpm/RPMS/*/*.rpm /out/`,
  apk: `
    arch="$(apk --print-arch)"
    mkdir -p /tmp/d/usr/share/sample /tmp/c "/out/$arch"
    echo "$CONTENT" > /tmp/d/usr/share/sample/text
    (cd /tmp/d && find usr | tar --format=posix --no-recursion -T - -cf - | abuild-tar --hash | gzip -n -9 > /tmp/data.tar.gz)
    printf 'pkgname = sample\\npkgver = %s-r0\\npkgdesc = Sample\\narch = %s\\nsize = 1\\nlicense = MIT\\ndatahash = %s\\n' \\
      "$VERSION" "$arch" "$(sha256sum /tmp/data.tar.gz | cut -d' ' -f1)" > /tmp/c/.PKGINFO
    (cd /tmp/c && tar --format=posix -cf - .PKGINFO | abuild-tar --cut | gzip -n -9 > /tmp/control.tar.gz)
    cat /tmp/control.tar.gz /tmp/data.tar.gz > "/out/$arch/sample-$VERSION-r0.apk"`,
};

// Installs "sample" from the repository in /repo, trusting only the key in /keys, and prints the
// file that it holds.
export const INSTALL: Readonly<Record<Kind, string>> = {
  apt: `
    rm -rf /etc/apt/sources.list.d/* /etc/apt/sources.list
    cp /keys/openpgp.public /etc/apt/keyrings/sample.asc
    echo 'deb [signed-by=/etc/apt/keyrings/sample.asc] file:///repo stable main' > /etc/apt/sources.list
    apt-get update -qq -o APT::Update::Error-Mode=any -o APT::Sandbox::User=root
    apt-get install -y -qq -o APT::Sandbox::User=root sample > /dev/null`,
  rpm: `
    rm -f /etc/yum.repos.d/*
    printf '[sample]\\nname=sample\\nbaseurl=file:///repo/$basearch\\ngpgcheck=1\\nrepo_gpgcheck=1\\ngpgkey=file:///keys/openpgp.public\\n' > /etc/yum.repos.d/sample.repo
    dnf install -y -q sample > /dev/null`,
  apk: `
    cp /keys/alpine.public "/etc/apk/keys/${KEY_NAME}.pub"
    echo /repo > /etc/apk/repositories
    apk update > /dev/null
    apk add -q sample`,
};

// Runs as the user of this machine, who then owns the files it makes, or as root.
export function docker(
  user: 'us' | 'root',
  kind: Kind,
  script: string,
  mounts: readonly string[],
  environment: Readonly<Record<string, string>> = {},
) {
  const { status, stdout, stderr } = spawnSync(
    'docker',
    ['run', '--rm', '--network', 'none', '-e', 'HOME=/tmp']
      .concat(['--user', user === 'root' ? '0' : US])
      .concat(mounts.flatMap(mount => ['-v', mount]))
      .concat(
        Object.entries(environment).flatMap(([name, value]) => [
          '-e',
          `${name}=${value}`,
        ]),
      )
      .concat([IMAGES.get(kind) ?? '', 'sh', '-euc', script]),
    { encoding: 'utf8' },
  );
  return { status, stdout, stderr };
}
