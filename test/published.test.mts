import { spawnSync } from 'node:child_process';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

const SCRIPT = fileURLToPath(
  new URL('../scripts/published.sh', import.meta.url),
);

// A mock of gh. The run of a tag has the number at the end of the tag, and the file "result"
// holds how its job "Publish to npm" ended.
const GH = `#!/bin/bash
case "$2" in
  *runs?branch=*) url="\${2#*branch=v1.0.}"; echo "\${url%%&*}" ;;
  */jobs) cat "$(dirname "$0")/result" ;;
esac
`;

describe('published.sh', () => {
  let folder = '';

  beforeEach(() => {
    folder = mkdtempSync(join(tmpdir(), 'published-'));
    writeFileSync(join(folder, 'gh'), GH, { mode: 0o755 });
  });
  afterEach(() => {
    rmSync(folder, { recursive: true });
  });

  function run(npm: string, result: string) {
    writeFileSync(join(folder, 'npm'), `#!/bin/bash\n${npm}\n`, {
      mode: 0o755,
    });
    writeFileSync(join(folder, 'result'), result);
    const { status, stdout } = spawnSync('bash', [SCRIPT, 'demo'], {
      encoding: 'utf8',
      env: {
        PATH: `${folder}:${process.env['PATH'] ?? ''}`,
        REPO: 'demo/demo',
        TAGS: 'v1.0.1\nv1.0.2\nv1.0.3',
        WAIT: '0',
        WORKFLOW: 'release.yml',
      },
    });
    return { status, stdout };
  }

  it('adds the versions that npm accepted and does not show yet', () => {
    expect(run(`echo '["1.0.1"]'`, 'success\n')).toStrictEqual({
      status: 0,
      stdout: '["1.0.1","1.0.2","1.0.3"]\n',
    });
  });

  it.each(['failure\n', 'null\n', ''])(
    'leaves out a version whose upload ended with "%s"',
    result => {
      expect(run(`echo '"1.0.1"'`, result)).toStrictEqual({
        status: 0,
        stdout: '["1.0.1"]\n',
      });
    },
  );

  it('gives an empty list for a package that is not on npm yet', () => {
    expect(run('echo "npm error code E404" >&2; exit 1', '')).toStrictEqual({
      status: 0,
      stdout: '[]\n',
    });
  });

  it('fails when npm does not answer', () => {
    expect(run('echo "npm error network" >&2; exit 1', '').status).toBe(1);
  });
});
