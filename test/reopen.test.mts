import { spawnSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

const SCRIPT = fileURLToPath(new URL('../scripts/reopen.sh', import.meta.url));
const CLOSE = 'pr close 7 --repo BlueRival/one';
const REOPEN = 'pr reopen 7 --repo BlueRival/one';

describe('reopen.sh', () => {
  let folder = '';

  beforeEach(() => {
    folder = mkdtempSync(join(tmpdir(), 'reopen-'));
  });
  afterEach(() => {
    rmSync(folder, { recursive: true });
  });

  // Runs the script with a mock of gh that refuses the calls with these numbers, from 1.
  function run(refused: readonly number[]) {
    const asked = join(folder, 'asked');
    writeFileSync(asked, '');
    writeFileSync(
      join(folder, 'gh'),
      `#!/bin/sh
echo "$@" >> "${asked}"
call="$(wc -l < "${asked}" | tr -d ' ')"
case " ${refused.join(' ')} " in *" $call "*) exit 1 ;; esac
`,
      { mode: 0o755 },
    );
    const { status, stdout } = spawnSync(
      'bash',
      [SCRIPT, 'BlueRival/one', '7'],
      {
        encoding: 'utf8',
        env: { PATH: `${folder}:${process.env['PATH'] ?? ''}`, WAIT: '0' },
      },
    );
    const calls = readFileSync(asked, 'utf8').trimEnd().split('\n');
    return { status, stdout, calls };
  }

  it('closes the pull request and opens it again', () => {
    expect(run([])).toStrictEqual({
      status: 0,
      stdout: '',
      calls: [CLOSE, REOPEN],
    });
  });

  it('leaves the pull request alone when it could not be closed', () => {
    const { status, calls } = run([1]);

    expect({ status, calls }).toStrictEqual({ status: 0, calls: [CLOSE] });
  });

  it('tries to open it again when a request failed', () => {
    const { status, calls } = run([2, 3]);

    expect({ status, calls }).toStrictEqual({
      status: 0,
      calls: [CLOSE, REOPEN, REOPEN, REOPEN],
    });
  });

  it('fails, and says what to do, when it stays closed', () => {
    const { status, stdout, calls } = run([2, 3, 4, 5, 6]);

    expect(status).toBe(1);
    expect(calls).toHaveLength(6);
    expect(stdout).toContain('reopen it, and approve it again');
  });
});
