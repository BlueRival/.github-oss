import { spawnSync } from 'node:child_process';
import {
  chmodSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { delimiter, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { write } from './repo.mts';

const SCRIPT = fileURLToPath(
  new URL('../scripts/upload-packages.sh', import.meta.url),
);

const REPOMD = 'rpm/x86_64/repodata/repomd.xml';

describe('upload-packages.sh', () => {
  let root = '';
  let release = '';
  let there = '';

  beforeEach(() => {
    root = mkdtempSync(join(tmpdir(), 'upload-'));
    release = join(root, 'release');
    there = join(root, 'there');
    mkdirSync(release);
    mkdirSync(there);
  });
  afterEach(() => {
    rmSync(root, { recursive: true, force: true });
  });

  function upload(environment: Readonly<Record<string, string>> = {}) {
    const { status, stdout, stderr } = spawnSync(
      'bash',
      [SCRIPT, release, there],
      { encoding: 'utf8', env: { ...process.env, ...environment } },
    );
    return { status, stdout, stderr };
  }

  const names = (): readonly string[] =>
    readdirSync(there, { recursive: true, withFileTypes: true })
      .filter(entry => entry.isFile())
      .map(entry => entry.name)
      .sort();

  // Release `version`: one more package, and an index with a name of its own.
  function next(version: string): void {
    rmSync(join(release, 'rpm/x86_64/repodata'), {
      recursive: true,
      force: true,
    });
    write(release, `rpm/x86_64/a-${version}.rpm`, version);
    write(release, `rpm/x86_64/repodata/${version}-primary.xml`, version);
    write(
      release,
      REPOMD,
      `<location href="repodata/${version}-primary.xml"/>`,
    );
  }

  it('sends a first release, and keeps one older index with each next one', () => {
    next('1');
    expect(upload()).toMatchObject({
      status: 0,
      stdout: '1 new packages, 1 new index files\nUploaded.\n',
    });
    next('2');
    expect(upload().status).toBe(0);
    expect(names()).toStrictEqual([
      '1-primary.xml',
      '2-primary.xml',
      'a-1.rpm',
      'a-2.rpm',
      'repomd.xml',
    ]);
    next('3');
    expect(upload().status).toBe(0);

    expect(names()).toStrictEqual([
      '2-primary.xml',
      '3-primary.xml',
      'a-1.rpm',
      'a-2.rpm',
      'a-3.rpm',
      'repomd.xml',
    ]);
    expect(readFileSync(join(there, REPOMD), 'utf8')).toContain('3-primary');
  });

  it('sends nothing when a published package would change', () => {
    next('1');
    upload();
    next('2');
    write(release, 'rpm/x86_64/a-1.rpm', 'other');

    const result = upload();

    expect(result.status).toBe(1);
    expect(result.stderr).toContain('changed: rpm/x86_64/a-1.rpm');
    expect(names()).toStrictEqual(['1-primary.xml', 'a-1.rpm', 'repomd.xml']);
  });

  // The real rsync, which stops at the call that is named. So each stop is one that can happen.
  it.each([
    ['the packages', 2, ['1-primary.xml', 'a-1.rpm', 'repomd.xml']],
    [
      'the index files',
      3,
      ['1-primary.xml', 'a-1.rpm', 'a-2.rpm', 'repomd.xml'],
    ],
    [
      'the entry files',
      4,
      ['1-primary.xml', '2-primary.xml', 'a-1.rpm', 'a-2.rpm', 'repomd.xml'],
    ],
  ])(
    'leaves the last release working when it stops before %s',
    (_, call, expected) => {
      next('1');
      upload();
      next('2');
      const bin = join(root, 'bin');
      mkdirSync(bin);
      writeFileSync(
        join(bin, 'rsync'),
        `#!/bin/sh
echo call >> "$COUNT"
[ "$(wc -l < "$COUNT")" -lt ${String(call)} ] || exit 12
PATH="\${PATH#*:}" exec rsync "$@"
`,
      );
      chmodSync(join(bin, 'rsync'), 0o755);

      const { status } = upload({
        COUNT: join(root, 'count'),
        PATH: `${bin}${delimiter}${process.env['PATH'] ?? ''}`,
      });

      expect(status).toBe(12);
      expect(names()).toStrictEqual(expected);
      expect(readFileSync(join(there, REPOMD), 'utf8')).toContain('1-primary');
    },
  );

  it('sends a page that changed only when PAGES names it', () => {
    write(release, 'setup.sh', 'one');
    upload();
    write(release, 'setup.sh', 'two');

    expect(upload().status).toBe(1);
    expect(upload({ PAGES: 'setup.sh' }).status).toBe(0);
    expect(readFileSync(join(there, 'setup.sh'), 'utf8')).toBe('two');
  });

  it('refuses a link, which could lead out of the folder', () => {
    symlinkSync('/etc/hosts', join(release, 'link'));

    const result = upload();

    expect(result.status).toBe(1);
    expect(result.stderr).toContain('link is not a plain file');
  });
});
