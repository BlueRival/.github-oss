import { execFileSync, spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

const SCRIPT = fileURLToPath(
  new URL('../scripts/readme-length.sh', import.meta.url),
);

describe('readme-length.sh', () => {
  let folder = '';

  beforeEach(() => {
    folder = mkdtempSync(join(tmpdir(), 'readme-length-'));
    mkdirSync(join(folder, 'files'));
  });
  afterEach(() => {
    rmSync(folder, { recursive: true });
  });

  // A package whose README has this many bytes, or that has none.
  function pack(name: string, bytes?: number): void {
    const source = join(folder, name);
    mkdirSync(join(source, 'package/docs'), { recursive: true });
    writeFileSync(join(source, 'package/package.json'), '{}');
    // Only the README of the package itself is on its page.
    writeFileSync(join(source, 'package/docs/README.md'), 'x'.repeat(60_000));
    if (bytes !== undefined) {
      writeFileSync(join(source, 'package/README.md'), 'x'.repeat(bytes));
    }
    const file = join(folder, 'files', `${name}.tgz`);
    execFileSync('tar', ['-czf', file, '-C', source, 'package']);
  }

  function check() {
    const { status, stdout } = spawnSync(
      'bash',
      [SCRIPT, join(folder, 'files')],
      { encoding: 'utf8' },
    );
    return { status, stdout };
  }

  it('passes a README at the limit', () => {
    pack('one', 50_000);

    expect(check()).toStrictEqual({
      status: 0,
      stdout: 'README.md in one.tgz has 50000 bytes. The limit is 50000.\n',
    });
  });

  it('fails one byte over it, and says the size, the limit and why', () => {
    pack('one', 50_001);

    expect(check()).toStrictEqual({
      status: 1,
      stdout:
        '::error::README.md in one.tgz has 50001 bytes, and the limit is 50000. npm keeps only the first 65,536 characters of a README and drops the rest without a warning.\n',
    });
  });

  it('checks every package of a project', () => {
    pack('a', 50_001);
    pack('b', 10);

    const { status, stdout } = check();

    expect(status).toBe(1);
    expect(stdout).toContain('README.md in a.tgz has 50001 bytes');
    expect(stdout).toContain('README.md in b.tgz has 10 bytes');
  });

  it('passes a package without a README', () => {
    pack('one');

    expect(check()).toStrictEqual({ status: 0, stdout: '' });
  });

  it('fails when the build made no package', () => {
    expect(check().status).toBe(1);
  });
});
