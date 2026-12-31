import { execFileSync, spawnSync } from 'node:child_process';
import {
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { NPM_SLOW } from '../scripts/rerun-rules.mts';

const SCRIPT = fileURLToPath(
  new URL('../scripts/publish-npm.sh', import.meta.url),
);

// A mock of npm. It shows a published version at the second look, and refuses a package that
// is named in the file "refused".
const NPM = `#!/bin/bash
cd "$(dirname "$0")"
case "$1" in
  view)
    key="$(printf %s "$2" | tr -c 'a-z0-9.' _)"
    [ -e "shown_$key" ] && exit 0
    [ -e slow ] && exit 1
    [ -e "sent_$key" ] && mv "sent_$key" "shown_$key"
    exit 1 ;;
  publish)
    id="$(tar -xzOf "\${@: -1}" package/package.json | jq -r '.name + "@" + .version')"
    grep -qx "$id" refused && exit 1
    grep -q "^$id " published && exit 1
    echo "$id $4" >> published
    touch "sent_$(printf %s "$id" | tr -c 'a-z0-9.' _)" ;;
esac
`;

describe('publish-npm.sh', () => {
  let folder = '';

  beforeEach(() => {
    folder = mkdtempSync(join(tmpdir(), 'publish-npm-'));
    writeFileSync(join(folder, 'npm'), NPM, { mode: 0o755 });
    writeFileSync(join(folder, 'published'), '');
    writeFileSync(join(folder, 'refused'), '');
    mkdirSync(join(folder, 'files'));
  });
  afterEach(() => {
    rmSync(folder, { recursive: true });
  });

  function pack(name: string, version = '1.2.3'): void {
    const source = join(folder, 'source');
    mkdirSync(join(source, 'package'), { recursive: true });
    writeFileSync(
      join(source, 'package/package.json'),
      JSON.stringify({ name, version }),
    );
    const file = `${name.replace('@', '').replace('/', '-')}-${version}.tgz`;
    execFileSync('tar', [
      '-czf',
      join(folder, 'files', file),
      '-C',
      source,
      'package',
    ]);
  }

  function run(main = '@demo/server') {
    const { status, stdout } = spawnSync(
      'bash',
      [
        SCRIPT,
        join(folder, 'files'),
        main,
        '1.2.3',
        'latest',
        join(folder, 'uploads'),
      ],
      {
        encoding: 'utf8',
        env: { PATH: `${folder}:${process.env['PATH'] ?? ''}`, WAIT: '0' },
      },
    );
    const published = readFileSync(join(folder, 'published'), 'utf8');
    return { status, stdout, published: published.split('\n').slice(0, -1) };
  }

  it('publishes the one package of a project, and does not wait until npm shows it', () => {
    pack('@demo/server');
    writeFileSync(join(folder, 'slow'), '');

    expect(run()).toStrictEqual({
      status: 0,
      stdout: 'npm accepted @demo/server@1.2.3.\n',
      published: ['@demo/server@1.2.3 latest'],
    });
  });

  it('publishes a second package only once npm shows the main one', () => {
    pack('a-demo');
    pack('@demo/server');

    expect(run()).toStrictEqual({
      status: 0,
      stdout:
        'npm accepted @demo/server@1.2.3.\nnpm shows @demo/server@1.2.3.\nnpm accepted a-demo@1.2.3.\n',
      published: ['@demo/server@1.2.3 latest', 'a-demo@1.2.3 latest'],
    });
  });

  it('publishes the rest when it runs again', () => {
    pack('a-demo');
    pack('@demo/server');
    writeFileSync(join(folder, 'refused'), 'a-demo@1.2.3\n');
    expect(run().status).toBe(1);

    writeFileSync(join(folder, 'refused'), '');
    const { status, published } = run();

    expect(status).toBe(0);
    expect(published).toStrictEqual([
      '@demo/server@1.2.3 latest',
      'a-demo@1.2.3 latest',
    ]);
  });

  // The job once ran until GitHub cancelled it, and nothing started it again.
  it('gives up between two packages while npm is slow, and only waits when it runs again', () => {
    pack('a-demo');
    pack('@demo/server');
    writeFileSync(join(folder, 'slow'), '');
    const first = run();

    expect(first.status).toBe(1);
    expect(first.stdout).toContain(`::error::${NPM_SLOW}@demo/server@1.2.3 `);

    rmSync(join(folder, 'slow'));
    expect(run()).toStrictEqual({
      status: 0,
      stdout:
        '@demo/server@1.2.3 was uploaded before.\nnpm shows @demo/server@1.2.3.\nnpm accepted a-demo@1.2.3.\n',
      published: ['@demo/server@1.2.3 latest', 'a-demo@1.2.3 latest'],
    });
  });

  it('publishes nothing when a package has another version', () => {
    pack('@demo/server');
    pack('a-demo', '1.2.2');

    const { status, stdout, published } = run();

    expect({ status, published }).toStrictEqual({ status: 1, published: [] });
    expect(stdout).toContain('a-demo has version 1.2.2');
  });

  it('publishes nothing when the main package is missing', () => {
    pack('a-demo');

    const { status, stdout, published } = run();

    expect({ status, published }).toStrictEqual({ status: 1, published: [] });
    expect(stdout).toContain('No file holds the package @demo/server');
  });
});
