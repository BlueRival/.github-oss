import { spawnSync } from 'node:child_process';
import {
  cpSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  realpathSync,
  rmSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { docker, INSTALL, KINDS, MAKE, type Kind } from './package-kinds.mts';
import { writeFreebsdBuild } from './freebsd-build.mts';
import { write } from './repo.mts';

const SCRIPTS = fileURLToPath(new URL('../scripts/', import.meta.url));

const SETTINGS = {
  NAME: 'Sample',
  OPENPGP: 'keys/sample.asc',
  ALPINE: 'keys/sample.rsa.pub',
  SIGN: '["setup.sh"]',
} as const;

// The folder of a build for each kind, and the folder of its repository.
const FOLDERS: Readonly<Record<Kind, readonly [string, string]>> = {
  apt: ['deb', 'apt'],
  rpm: ['rpm', 'rpm'],
  apk: ['apk', 'alpine'],
};

function run(
  script: string,
  folders: readonly string[],
  environment: Readonly<Record<string, string>> = {},
) {
  const { status, stdout, stderr } = spawnSync(
    'bash',
    [join(SCRIPTS, script), ...folders],
    {
      encoding: 'utf8',
      env: { ...process.env, ...SETTINGS, ...environment },
    },
  );
  return { status, stdout, stderr };
}

describe('test-keys.sh and make-repositories.sh', () => {
  let root = '';
  let first = '';
  let work = '';
  let built = '';
  let repositories = '';
  let keys = '';

  // What a build of a project makes: the program "sample", of each kind, and the pages.
  function build(folder: string, version: string): void {
    for (const kind of KINDS) {
      const out = join(folder, 'sample', FOLDERS[kind][0]);
      mkdirSync(out, { recursive: true });
      const made = docker('us', kind, MAKE[kind], [`${out}:/out`], {
        VERSION: version,
        CONTENT: version,
      });
      expect(made.status, made.stderr).toBe(0);
    }
    write(folder, 'pages/setup.sh', '#!/bin/sh\necho setup\n');
    write(folder, 'pages/index.html', '<p>How to install</p>\n');
  }

  const make = (environment: Readonly<Record<string, string>> = {}) =>
    run('make-repositories.sh', [built, repositories, keys], environment);

  // Installs with the public keys of the pages, as a user does.
  function install(kind: Kind) {
    const trusted = join(work, 'trusted');
    mkdirSync(trusted, { recursive: true });
    cpSync(
      join(repositories, SETTINGS.OPENPGP),
      join(trusted, 'openpgp.public'),
    );
    cpSync(join(repositories, SETTINGS.ALPINE), join(trusted, 'alpine.public'));
    return docker(
      'root',
      kind,
      `${INSTALL[kind]}\ncat /usr/share/sample/text`,
      [
        `${join(repositories, 'sample', FOLDERS[kind][1])}:/repo:ro`,
        `${trusted}:/keys:ro`,
      ],
    );
  }

  beforeAll(() => {
    // The real path, because Docker does not follow the link that macOS has for this folder.
    root = realpathSync(mkdtempSync(join(tmpdir(), 'make-repositories-')));
    first = join(root, 'first');
    build(first, '1.0');
  }, 300_000);
  afterAll(() => {
    rmSync(root, { recursive: true, force: true });
  });
  beforeEach(() => {
    work = mkdtempSync(join(root, 'work-'));
    built = join(work, 'built');
    repositories = join(work, 'repositories');
    keys = join(work, 'keys');
    cpSync(first, built, { recursive: true });
    const made = run('test-keys.sh', [built, keys]);
    expect(made.status, made.stderr).toBe(0);
  });

  it('makes repositories that each package manager installs from with the public keys of the pages', () => {
    const made = make();

    expect(made.status, made.stderr).toBe(0);
    for (const kind of KINDS) {
      expect(install(kind)).toMatchObject({ status: 0, stdout: '1.0\n' });
    }
    expect(readFileSync(join(repositories, 'setup.sh.asc'), 'utf8')).toMatch(
      /^-----BEGIN PGP SIGNED MESSAGE-----/u,
    );
    expect(
      readFileSync(`${repositories}.pages`, 'utf8').trim().split('\n').sort(),
    ).toStrictEqual([
      'index.html',
      'keys/sample.asc',
      'keys/sample.rsa.pub',
      'setup.sh',
      'setup.sh.asc',
    ]);
  });

  it('leaves out a program that is published already, and adds a new version of it', () => {
    expect(make().status).toBe(0);
    const index = join(repositories, 'sample/rpm');
    expect(existsSync(index)).toBe(true);

    const again = make();
    expect(again.status, again.stderr).toBe(0);
    expect(again.stdout).toContain(
      '::notice::sample is left out: its packages are published already.',
    );

    const pages = join(built, 'pages');
    const kept = join(work, 'pages');
    cpSync(pages, kept, { recursive: true });
    rmSync(built, { recursive: true });
    build(built, '1.1');
    cpSync(kept, pages, { recursive: true });
    const next = make();
    expect(next.status, next.stderr).toBe(0);
    expect(next.stdout).not.toContain('left out');
    expect(install('apt')).toMatchObject({ status: 0, stdout: '1.1\n' });
  });

  // The whole way of two releases. The second starts from what the first one uploaded.
  it('makes a release that people install, and then the next one from what is published', () => {
    const server = join(work, 'server');
    mkdirSync(server);
    const upload = () =>
      run('upload-packages.sh', [repositories, server], {
        PAGES: readFileSync(`${repositories}.pages`, 'utf8'),
      });
    expect(make().status).toBe(0);
    const one = upload();
    expect(one.status, one.stderr).toBe(0);

    rmSync(repositories, { recursive: true });
    cpSync(server, repositories, { recursive: true });
    rmSync(join(built, 'sample'), { recursive: true });
    const pages = join(work, 'pages');
    cpSync(join(built, 'pages'), pages, { recursive: true });
    build(built, '1.1');
    cpSync(pages, join(built, 'pages'), { recursive: true });
    write(built, 'pages/setup.sh', '#!/bin/sh\necho new setup\n');
    const made = make();
    expect(made.status, made.stderr).toBe(0);
    const two = upload();
    expect(two.status, two.stderr).toBe(0);

    rmSync(repositories, { recursive: true });
    cpSync(server, repositories, { recursive: true });
    for (const kind of KINDS) {
      expect(install(kind)).toMatchObject({ status: 0, stdout: '1.1\n' });
    }
    expect(readFileSync(join(server, 'setup.sh.asc'), 'utf8')).toContain(
      'new setup',
    );
  });

  it('signs FreeBSD repositories, and tells the same package of another system apart', () => {
    rmSync(join(built, 'sample'), { recursive: true });
    const folder = join(built, 'sample/freebsd');
    writeFreebsdBuild(join(folder, '15-amd64'), 'FreeBSD:15:amd64', ['1.0']);
    const first = make();
    expect(first.status, first.stderr).toBe(0);

    writeFreebsdBuild(join(folder, '15-arm64'), 'FreeBSD:15:aarch64', ['1.0']);
    const second = make();
    expect(second.status, second.stderr).toBe(0);

    expect(second.stdout).not.toContain('left out');
    for (const abi of ['FreeBSD:15:amd64', 'FreeBSD:15:aarch64']) {
      expect(
        existsSync(
          join(repositories, 'sample/freebsd', abi, 'All/sample-1.0.pkg'),
        ),
      ).toBe(true);
    }
    expect(make().stdout).toContain('sample is left out');
  });

  it.each([
    ['OpenPGP', 'openpgp.secret'],
    ['Alpine', 'alpine.secret'],
  ])('refuses an %s key that is not the one people install', (name, file) => {
    const other = join(work, 'other');
    mkdirSync(join(work, 'elsewhere'));
    expect(run('test-keys.sh', [join(work, 'elsewhere'), other]).status).toBe(
      0,
    );
    cpSync(join(other, file), join(keys, file));

    const made = make();

    expect(made.status).toBe(1);
    expect(made.stderr).toContain(`The ${name} key is not the one of pages/`);
    expect(existsSync(repositories)).toBe(false);
  });

  it('refuses a kind of package that it does not know', () => {
    write(built, 'sample/zip/sample.zip', 'x');

    const made = make();

    expect(made.status).toBe(1);
    expect(made.stderr).toContain('sample/zip is no kind of package');
  });

  it('refuses a page whose signed copy would differ from it', () => {
    write(built, 'pages/setup.sh', 'echo setup \n');

    const made = make();

    expect(made.status).toBe(1);
    expect(made.stderr).toContain('The signed copy of setup.sh differs');
  });

  it('refuses when a page to sign was not built', () => {
    const made = make({ SIGN: '["install.sh"]' });

    expect(made.status).toBe(1);
    expect(made.stderr).toContain('The build made no pages/install.sh');
  });
});
