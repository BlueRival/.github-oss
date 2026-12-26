import { spawnSync } from 'node:child_process';
import {
  mkdirSync,
  mkdtempSync,
  readdirSync,
  realpathSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  docker,
  INSTALL,
  KEY_NAME,
  KINDS,
  MAKE,
  type Kind,
} from './package-kinds.mts';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';

// These tests make real packages and signed repositories of them, and install from those with
// the real package managers, in the containers that a release uses. No container has a network.

const SCRIPT = fileURLToPath(
  new URL('../scripts/package-repository.sh', import.meta.url),
);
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

  // During an upload, the files with fixed names may belong to the next release already.
  it('gives apt its index files by their checksum, so the ones with fixed names may change', () => {
    const made = release('apt', makePackage('apt', '1.0', 'one'), ours);
    expect(made.status, made.stderr).toBe(0);
    for (const arch of ['amd64', 'arm64']) {
      const folder = join(work, 'repo/dists/stable/main', `binary-${arch}`);
      writeFileSync(join(folder, 'Packages'), 'of the next release');
      writeFileSync(join(folder, 'Packages.gz'), 'of the next release');
    }

    expect(install('apt', ours)).toMatchObject({ status: 0, stdout: 'one\n' });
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
