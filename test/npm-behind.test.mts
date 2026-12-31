// Releases while npm is slow, with the scripts that the workflows run: the order of releases,
// publishing, what Care decides, and the start of the next release. Only the line of runs is
// played here, the way GitHub keeps it: one release at a time, and a run that is started again
// goes to the end.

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

const SCRIPTS = fileURLToPath(new URL('../scripts/', import.meta.url));
const VERSIONS = ['0.4.19', '0.4.20', '0.4.21'];

// A mock of npm. It accepts every version once, and shows only 0.4.18: it is slow for hours.
const NPM = `#!/bin/bash
cd "$(dirname "$0")"
case "$1 $3" in
  "view versions") echo '"0.4.18"' ;;
  "view version") echo look >> looks; exit 1 ;;
  publish*)
    version="$(tar -xzOf "\${@: -1}" package/package.json | jq -r .version)"
    if grep -Fxq "$version" uploaded; then exit 1; fi
    echo "$version" >> uploaded ;;
esac
`;

// A mock of gh. The id of a run is the last number of its version. It keeps one issue, and the
// runs that somebody asked to start again.
const GH = `#!/bin/bash
cd "$(dirname "$0")"
case "$*" in
  *"Publish to npm"*) url="\${2#*runs/}"; if grep -Fxq "0.4.\${url%/jobs}" uploaded; then echo success; else echo failure; fi ;;
  *matching-refs*) printf 'v0.4.18\\nv0.4.19\\nv0.4.20\\nv0.4.21\\n' ;;
  *runs?branch=v0.4.*) url="$2"; run="\${url#*branch=v0.4.}"; echo "\${run%%&*}" ;;
  *actions/runs/*/jobs*) url="\${2#*runs/}"; if grep -Fxq "\${url%/jobs}" failed; then echo Release; fi ;;
  "workflow run"*) echo "\${@: -1}" >> asked ;;
  "issue list"*) if [ -s issue ]; then echo 1; fi ;;
  "issue create"*) echo "\${@: -1}" >> issue; echo create >> issues ;;
  "issue close"*) echo close >> issues ;;
esac
`;

interface Ran {
  readonly status: number | null;
  readonly stdout: string;
}

describe('releases while npm is slow', () => {
  let folder = '';

  beforeEach(() => {
    folder = mkdtempSync(join(tmpdir(), 'npm-behind-'));
    writeFileSync(join(folder, 'npm'), NPM, { mode: 0o755 });
    writeFileSync(join(folder, 'gh'), GH, { mode: 0o755 });
    for (const file of [
      'uploaded',
      'looks',
      'failed',
      'asked',
      'issue',
      'issues',
    ]) {
      writeFileSync(join(folder, file), '');
    }
    for (const version of VERSIONS) {
      const source = join(folder, `source-${version}`);
      mkdirSync(join(source, 'package'), { recursive: true });
      mkdirSync(join(folder, version));
      writeFileSync(
        join(source, 'package/package.json'),
        JSON.stringify({ name: 'demo', version }),
      );
      const file = join(folder, version, 'demo.tgz');
      execFileSync('tar', ['-czf', file, '-C', source, 'package']);
    }
  });
  afterEach(() => {
    rmSync(folder, { recursive: true });
  });

  const read = (file: string): readonly string[] =>
    readFileSync(join(folder, file), 'utf8').split('\n').filter(Boolean);

  function run(
    command: string,
    args: readonly string[],
    more: Readonly<Record<string, string>> = {},
  ): Ran {
    const { status, stdout } = spawnSync(command, args, {
      encoding: 'utf8',
      env: {
        PATH: `${folder}:${process.env['PATH'] ?? ''}`,
        WAIT: '0',
        REPO: 'demo/demo',
        ...more,
      },
    });
    return { status, stdout };
  }

  // The jobs of publish.yml that matter here, up to the one that fails.
  function release(version: string): { job: string; ran: Ran } {
    const tags = ['0.4.18', ...VERSIONS].map(each => `v${each}`).join('\n');
    const published = run('bash', [`${SCRIPTS}published.sh`, 'demo'], {
      TAGS: tags,
      WORKFLOW: 'release.yml',
    });
    const order = run('node', [`${SCRIPTS}release-order.mts`], {
      VERSION: version,
      TAGS: tags,
      PUBLISHED: published.stdout,
    });
    if (order.status !== 0) {
      return { job: 'The tag is a merge', ran: order };
    }
    const npm = run('bash', [
      `${SCRIPTS}publish-npm.sh`,
      join(folder, version),
      'demo',
      version,
      'latest',
      join(folder, `uploads-${version}`),
    ]);
    if (npm.status !== 0) {
      return { job: 'Publish to npm', ran: npm };
    }
    const next = run('bash', [`${SCRIPTS}next-release.sh`], {
      PACKAGE: 'demo',
      TAG: `v${version}`,
      WORKFLOW: 'release.yml',
      BRANCH: 'main',
    });
    return { job: 'The next release', ran: next };
  }

  // What Care does with a failed release. Gives whether the release runs again.
  function care(version: string, job: string, stdout: string): boolean {
    const annotations = stdout
      .split('\n')
      .filter(line => line.startsWith('::error::'))
      .map(line => line.slice('::error::'.length));
    const decision = run('node', [`${SCRIPTS}rerun.mts`], {
      JOBS: JSON.stringify([{ name: job, annotations }]),
      ATTEMPT: '1',
    }).stdout.trim();
    const [next = '', why = ''] = decision.split(/: (.*)/u);
    expect(['slow', 'order']).toContain(next);
    run('bash', [`${SCRIPTS}report-behind.sh`], {
      TAG: `v${version}`,
      WHY: why,
      URL: 'https://example.com/run',
    });
    return next === 'slow';
  }

  // Works through the line until it is empty, and gives the order of the releases in it.
  function workThrough(line: readonly string[]): readonly string[] {
    const waiting = [...line];
    const turns: string[] = [];
    for (let turn = 0; turn < 20 && waiting.length > 0; turn += 1) {
      const version = waiting.shift() ?? '';
      const id = version.split('.')[2] ?? '';
      turns.push(version);
      const asked = read('asked').length;
      const { job, ran } = release(version);
      const failed = read('failed').filter(each => each !== id);
      if (ran.status !== 0) {
        failed.push(id);
        if (care(version, job, ran.stdout)) {
          waiting.push(version);
        }
      }
      writeFileSync(
        join(folder, 'failed'),
        failed.map(each => `${each}\n`).join(''),
      );
      for (const each of read('asked').slice(asked)) {
        waiting.push(`0.4.${each.replace('retry=', '')}`);
      }
    }
    return turns;
  }

  it('publishes every version at once while npm shows none of them', () => {
    expect(workThrough(VERSIONS)).toStrictEqual(VERSIONS);
    expect(read('uploaded')).toStrictEqual(VERSIONS);
    expect(read('issues')).toStrictEqual([]);
    // One look at npm for each version, before its upload, and none after it.
    expect(read('looks')).toHaveLength(VERSIONS.length);
  });

  // GitHub does not promise the order of the line.
  it('publishes in order when a release comes before its turn, with nobody starting a run', () => {
    expect(workThrough(['0.4.20', '0.4.19', '0.4.21'])).toStrictEqual([
      '0.4.20',
      '0.4.19',
      '0.4.21',
      '0.4.20',
      '0.4.21',
    ]);
    expect(read('uploaded')).toStrictEqual(VERSIONS);
    expect(read('issues')).toStrictEqual(['create', 'close']);
    expect(read('issue')[0]).toMatch(
      /^The release v0\.4\.20 stopped first: The release before this one is not on npm yet: 0\.4\.19/u,
    );
  });
});
