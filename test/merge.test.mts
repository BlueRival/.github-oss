import { spawnSync } from 'node:child_process';
import {
  existsSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

const SCRIPT = fileURLToPath(new URL('../scripts/merge.sh', import.meta.url));

// A mock of gh. GitHub refuses the first merge. The label comes off after the first look at it
// when the file "off" is there.
const GH = `#!/bin/bash
cd "$(dirname "$0")"
case "$*" in
  "pr merge"*) echo merge >> merges; [ "$(grep -c merge merges)" -gt 1 ] ;;
  "pr view"*) echo 'OPEN tip' ;;
  *issues/7/events*)
    if [ -e off ] && [ -e looked ]; then echo 'unlabeled ada'; else echo 'labeled ada'; fi
    touch looked ;;
esac
`;

describe('merge.sh', () => {
  let folder = '';

  beforeEach(() => {
    folder = mkdtempSync(join(tmpdir(), 'merge-'));
    writeFileSync(join(folder, 'gh'), GH, { mode: 0o755 });
  });
  afterEach(() => {
    rmSync(folder, { recursive: true });
  });

  function merge() {
    const { status } = spawnSync('bash', [SCRIPT], {
      encoding: 'utf8',
      env: {
        PATH: `${folder}:${process.env['PATH'] ?? ''}`,
        WAIT: '0',
        GITHUB_OUTPUT: join(folder, 'output'),
        REPO: 'demo/one',
        PULL_REQUEST: '7',
        TIP: 'tip',
        APPROVED_PULL_REQUEST: '7',
        APPROVED_HEAD: 'old',
        APPROVALS: 'label ada',
      },
    });
    const merges = join(folder, 'merges');
    return {
      status,
      output: readFileSync(join(folder, 'output'), 'utf8'),
      tries: existsSync(merges)
        ? readFileSync(merges, 'utf8').trim().split('\n').length
        : 0,
    };
  }

  it('tries again when GitHub refuses the merge', () => {
    expect(merge()).toStrictEqual({
      status: 0,
      output: 'merged=true\n',
      tries: 2,
    });
  });

  it('does not try again when the approval was withdrawn in between', () => {
    writeFileSync(join(folder, 'off'), '');
    expect(merge()).toStrictEqual({
      status: 0,
      output: 'withdrawn=true\n',
      tries: 1,
    });
  });
});
