import { spawnSync } from 'node:child_process';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { RUNNER_LOST } from '../scripts/rerun-rules.mts';

const FAILED_JOBS = fileURLToPath(
  new URL('../scripts/failed-jobs.sh', import.meta.url),
);
const RERUN = fileURLToPath(new URL('../scripts/rerun.mts', import.meta.url));

describe('failed-jobs.sh', () => {
  let folder = '';

  beforeEach(() => {
    folder = mkdtempSync(join(tmpdir(), 'failed-jobs-'));
  });
  afterEach(() => {
    rmSync(folder, { recursive: true });
  });

  // What the workflow Care decides about a run with one failed job that left these messages. The
  // mock of gh answers with them, in the form of GitHub, and applies the filter it is given.
  function decide(messages: readonly string[]) {
    const jobs = {
      jobs: [
        { name: 'Test', conclusion: 'failure', check_run_url: 'checks/1' },
      ],
    };
    writeFileSync(join(folder, 'jobs.json'), JSON.stringify(jobs));
    writeFileSync(
      join(folder, 'annotations.json'),
      JSON.stringify(messages.map(message => ({ message }))),
    );
    writeFileSync(
      join(folder, 'gh'),
      `#!/bin/bash
case "$2" in */annotations) file=annotations ;; *) file=jobs ;; esac
while [ "$1" != --jq ]; do shift; done
jq -r "$2" "${folder}/$file.json"
`,
      { mode: 0o755 },
    );
    const environment = {
      PATH: `${folder}:${process.env['PATH'] ?? ''}`,
      REPO: 'BlueRival/one',
    };
    const listed = spawnSync('bash', [FAILED_JOBS, '5', '1'], {
      encoding: 'utf8',
      env: environment,
    });
    const { status, stdout, stderr } = spawnSync(process.execPath, [RERUN], {
      encoding: 'utf8',
      env: { ...environment, JOBS: listed.stdout, ATTEMPT: '1' },
    });
    return { status, stdout, stderr };
  }

  // Pull request 59 of this repository on 2026-12-26: a failed test put its whole output into
  // the message, and Care ended with an error of its own.
  it('decides about a job that left a message of any length', () => {
    expect(decide(['x'.repeat(60_000)])).toEqual({
      status: 0,
      stdout: 'stop: Test failed on its own\n',
      stderr: '',
    });
  });

  it('decides about a job that left more messages than any decision needs', () => {
    const messages = Array.from(
      { length: 200 },
      (_, i) => `Error ${String(i)}`,
    );

    expect(decide(messages)).toEqual({
      status: 0,
      stdout: 'stop: Test failed on its own\n',
      stderr: '',
    });
  });

  it('still sees that GitHub found no runner, behind many other messages', () => {
    const messages = Array.from(
      { length: 200 },
      (_, i) => `Error ${String(i)}`,
    );
    const lost = `${RUNNER_LOST} of type hosted ${'x'.repeat(2000)}`;

    expect(decide([...messages, lost])).toEqual({
      status: 0,
      stdout: 'rerun: GitHub found no runner for: Test\n',
      stderr: '',
    });
  });
});
