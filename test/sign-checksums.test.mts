import { execFileSync, spawnSync } from 'node:child_process';
import {
  mkdirSync,
  mkdtempSync,
  readFileSync,
  readdirSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';

const SCRIPT = fileURLToPath(
  new URL('../scripts/sign-checksums.sh', import.meta.url),
);

interface Key {
  readonly secret: string;
  readonly fingerprint: string;
}

describe('sign-checksums.sh', () => {
  let root = '';
  let files = '';
  let ours: Key = { secret: '', fingerprint: '' };
  let other: Key = ours;

  // A real key made for this test: a primary key, and a subkey that signs, of which only the
  // subkey is given out, as a project does.
  function makeKey(name: string): Key {
    // Short: gpg refuses a home whose path is too long for its socket.
    const home = mkdtempSync(join(root, 'k'));
    const gpg = (...args: readonly string[]): string =>
      execFileSync('gpg', ['--homedir', home, '--batch', '--quiet', ...args], {
        encoding: 'utf8',
        stdio: ['ignore', 'pipe', 'ignore'],
      });
    const free = ['--pinentry-mode', 'loopback', '--passphrase', ''];
    gpg(...free, '--quick-gen-key', name, 'ed25519', 'cert', 'never');
    const fingerprint =
      /^fpr:+(?<print>[0-9A-F]{40}):/mu.exec(
        gpg('--with-colons', '--list-keys'),
      )?.groups?.['print'] ?? '';
    gpg(...free, '--quick-add-key', fingerprint, 'ed25519', 'sign', 'never');
    const secret = gpg(...free, '--armor', '--export-secret-subkeys', name);
    return { secret, fingerprint };
  }

  function sign(environment: Readonly<Record<string, string>>) {
    const { status, stdout, stderr } = spawnSync('bash', [SCRIPT, files], {
      encoding: 'utf8',
      env: { PATH: process.env['PATH'] ?? '', TMPDIR: root, ...environment },
    });
    return { status, stdout, stderr };
  }

  beforeAll(() => {
    root = mkdtempSync(join(tmpdir(), 's'));
    ours = makeKey('ours');
    other = makeKey('other');
  });
  afterAll(() => {
    rmSync(root, { recursive: true });
  });
  beforeEach(() => {
    files = mkdtempSync(join(root, 'f'));
    writeFileSync(join(files, 'b.tar.gz'), 'b');
    writeFileSync(join(files, 'a.tar.gz'), 'a');
  });

  it('lists the checksum of every file, and signs the list with the key of the project', () => {
    const ran = sign({
      SIGNING_KEY: ours.secret,
      FINGERPRINT: ours.fingerprint,
    });

    expect(ran).toEqual({
      status: 0,
      stdout: `SHA256SUMS of 2 files, signed by ${ours.fingerprint}\n`,
      stderr: '',
    });
    expect(readFileSync(join(files, 'SHA256SUMS'), 'utf8')).toBe(
      'ca978112ca1bbdcafac231b39a23dc4da786eff8147c4e72b9807785afee48bb  a.tar.gz\n' +
        '3e23e8160039594a33894f6564e1b1348bbd7a0088d42c4acb73eeaed59c009d  b.tar.gz\n',
    );
    expect(readFileSync(join(files, 'SHA256SUMS.asc'), 'utf8')).toMatch(
      /^-----BEGIN PGP SIGNATURE-----/u,
    );
  });

  it('refuses a signature of another key than the settings name', () => {
    const ran = sign({
      SIGNING_KEY: other.secret,
      FINGERPRINT: ours.fingerprint,
    });

    expect(ran.status).toBe(1);
    expect(ran.stderr).toContain(
      `the key in SIGNING_OPENPGP_SUBKEY is not ${ours.fingerprint}`,
    );
  });

  it.each([
    ['no key', '', 'has no secret SIGNING_OPENPGP_SUBKEY'],
    ['a text that is no key', 'secret words', 'holds no OpenPGP key'],
  ])('refuses %s, and never prints it', (_, key, message) => {
    const ran = sign({ SIGNING_KEY: key, FINGERPRINT: ours.fingerprint });

    expect(ran.status).toBe(1);
    expect(ran.stderr).toContain(message);
    expect(ran.stderr + ran.stdout).not.toContain('secret words');
  });

  it('refuses a folder in the files, which a release cannot hold', () => {
    mkdirSync(join(files, 'inside'));

    const ran = sign({
      SIGNING_KEY: ours.secret,
      FINGERPRINT: ours.fingerprint,
    });

    expect(ran.status).toBe(1);
    expect(ran.stderr).toContain('inside is not a file');
  });

  it('leaves no key behind', () => {
    const before = readdirSync(root).length;

    sign({ SIGNING_KEY: ours.secret, FINGERPRINT: ours.fingerprint });

    expect(readdirSync(root)).toHaveLength(before);
  });
});
