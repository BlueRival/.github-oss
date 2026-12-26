import { spawnSync } from 'node:child_process';
import {
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  realpathSync,
  rmSync,
} from 'node:fs';
import { tmpdir, userInfo } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';

// These tests make real packages and signed repositories of them, and install from those with
// the real package managers, in the containers that a release uses. No container has a network.

const SCRIPT = fileURLToPath(
  new URL('../scripts/package-repository.sh', import.meta.url),
);
const KINDS = ['apt', 'rpm', 'apk'] as const;
type Kind = (typeof KINDS)[number];

// The image of each kind, from the script itself, so the tests use what a release uses.
const IMAGES = new Map(
  [
    ...readFileSync(SCRIPT, 'utf8').matchAll(
      /^ {2}(?<kind>[a-z]+)\) image=(?<image>\S+) ;;$/gmu,
    ),
  ].map(({ groups }) => [groups?.['kind'], groups?.['image'] ?? '']),
);

const KEY_NAME = 'sample.rsa';
const { uid, gid } = userInfo();
const US = `${String(uid)}:${String(gid)}`;

// Makes the package "sample" for this machine in /out. It installs one file with CONTENT.
const MAKE: Readonly<Record<Kind, string>> = {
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
const INSTALL: Readonly<Record<Kind, string>> = {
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

// What each package manager says about a signature of a key that it does not trust.
const REFUSAL: Readonly<Record<Kind, RegExp>> = {
  apt: /NO_PUBKEY|Missing key|not signed/u,
  rpm: /GPG|repomd\.xml/u,
  apk: /BAD signature/u,
};

describe('package-repository.sh', () => {
  let root = '';
  let ours = '';
  let other = '';
  let work = '';

  // Runs as the user of this machine, who then owns the files it makes, or as root.
  function docker(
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

  // Test keys of both sorts, as a project has them.
  function makeKeys(name: string): string {
    const keys = join(root, name);
    mkdirSync(keys);
    const made = docker(
      'us',
      'apt',
      `export GNUPGHOME="$(mktemp -d)"
      free="--batch --quiet --pinentry-mode loopback"
      gpg $free --passphrase '' --quick-gen-key 'Test <test@example.invalid>' rsa3072 cert never
      print="$(gpg --with-colons --list-keys | awk -F: '$1 == "fpr" { print $10; exit }')"
      gpg $free --passphrase '' --quick-add-key "$print" rsa3072 sign never
      gpg $free --passphrase '' --armor --export-secret-subkeys "$print" > /keys/openpgp.secret
      gpg --armor --export "$print" > /keys/openpgp.public
      openssl genrsa -out /keys/alpine.secret 3072
      openssl rsa -in /keys/alpine.secret -pubout -out /keys/alpine.public
      chmod 644 /keys/*`,
      [`${keys}:/keys`],
    );
    expect(made.status, made.stderr).toBe(0);
    return keys;
  }

  // A folder with the package "sample" of the version, with the content.
  function makePackage(kind: Kind, version: string, content: string): string {
    const out = mkdtempSync(join(work, 'new-'));
    const made = docker('us', kind, MAKE[kind], [`${out}:/out`], {
      VERSION: version,
      CONTENT: content,
    });
    expect(made.status, made.stderr).toBe(0);
    return out;
  }

  function release(kind: Kind, packages: string, keys: string) {
    const { status, stdout, stderr } = spawnSync(
      'bash',
      [SCRIPT, kind, packages, join(work, 'repo'), keys],
      {
        encoding: 'utf8',
        env: { ...process.env, NAME: 'Sample', KEY_NAME },
      },
    );
    return { status, stdout, stderr };
  }

  // What a user gets who trusts the key: the file of the package that was installed.
  const install = (kind: Kind, keys: string) =>
    docker('root', kind, `${INSTALL[kind]}\ncat /usr/share/sample/text`, [
      `${join(work, 'repo')}:/repo:ro`,
      `${keys}:/keys:ro`,
    ]);

  beforeAll(() => {
    // The real path, because Docker does not follow the link that macOS has for this folder.
    root = realpathSync(mkdtempSync(join(tmpdir(), 'package-repository-')));
    ours = makeKeys('ours');
    other = makeKeys('other');
  }, 300_000);
  afterAll(() => {
    rmSync(root, { recursive: true, force: true });
  });
  beforeEach(() => {
    work = mkdtempSync(join(root, 'work-'));
    mkdirSync(join(work, 'repo'));
  });

  describe.each(KINDS)('%s', kind => {
    it('makes a repository that the package manager accepts, and an update of it', () => {
      const first = release(kind, makePackage(kind, '1.0', 'one'), ours);
      expect(first.status, first.stderr).toBe(0);
      expect(install(kind, ours)).toMatchObject({ status: 0, stdout: 'one\n' });

      const second = release(kind, makePackage(kind, '1.1', 'two'), ours);
      expect(second.status, second.stderr).toBe(0);
      expect(second.stdout).toMatch(/: 2 packages$/mu);
      expect(install(kind, ours)).toMatchObject({ status: 0, stdout: 'two\n' });
    });

    it('makes one that a user with another key refuses', () => {
      const made = release(kind, makePackage(kind, '1.0', 'one'), other);
      expect(made.status, made.stderr).toBe(0);

      const refused = install(kind, ours);
      expect(refused.status).not.toBe(0);
      expect(refused.stdout + refused.stderr).toMatch(REFUSAL[kind]);
    });

    it('takes a published package again, and refuses it with other content', () => {
      const packages = makePackage(kind, '1.0', 'one');
      expect(release(kind, packages, ours).status).toBe(0);
      expect(release(kind, packages, ours).status).toBe(0);
      const before = readdirSync(join(work, 'repo'), {
        recursive: true,
      }).length;

      const changed = release(kind, makePackage(kind, '1.0', 'changed'), ours);

      expect(changed.status).toBe(1);
      expect(changed.stderr).toContain('published already, with other content');
      expect(readdirSync(join(work, 'repo'), { recursive: true })).toHaveLength(
        before,
      );
    });

    it('refuses to make an empty repository', () => {
      const empty = join(work, 'empty');
      mkdirSync(empty);

      const made = release(kind, empty, ours);

      expect(made.status).toBe(1);
      expect(made.stderr).toContain('neither new nor published');
    });
  });

  it('gives apt its index files by their checksum', () => {
    const made = release('apt', makePackage('apt', '1.0', 'one'), ours);
    expect(made.status, made.stderr).toBe(0);
    const stable = join(work, 'repo', 'dists', 'stable');

    const text = readFileSync(join(stable, 'Release'), 'utf8');
    const hashes = readdirSync(
      join(stable, 'main', 'binary-amd64', 'by-hash', 'SHA256'),
    );

    expect(text).toMatch(/^Acquire-By-Hash: yes$/mu);
    expect(hashes).toHaveLength(2);
    expect(hashes.filter(hash => !text.includes(hash))).toStrictEqual([]);
  });

  it('refuses a kind it does not know', () => {
    const { status, stderr } = spawnSync(
      'bash',
      [SCRIPT, 'zip', work, work, ours],
      { encoding: 'utf8' },
    );

    expect(status).toBe(1);
    expect(stderr).toContain('"zip" is not a kind of repository');
  });
});
