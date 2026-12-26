import { spawnSync } from 'node:child_process';
import { chmodSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

const SCRIPT = fileURLToPath(
  new URL('../scripts/merged-pulls.sh', import.meta.url),
);
const COMMIT = 'a'.repeat(40);
const OTHER = 'b'.repeat(40);
const HEAD = 'c'.repeat(40);

function pull(number: number, mergeCommit: string, mergedAt: string | null) {
  return {
    number,
    merged_at: mergedAt,
    merge_commit_sha: mergeCommit,
    base: { ref: 'main' },
    head: { sha: HEAD },
  };
}

describe('merged-pulls.sh', () => {
  let folder = '';

  beforeEach(() => {
    folder = mkdtempSync(join(tmpdir(), 'merged-pulls-'));
  });
  afterEach(() => {
    rmSync(folder, { recursive: true });
  });

  // Runs the script with a mock of gh that prints these pages, one JSON list after the other.
  function run(pages: readonly (readonly object[])[], exit = 0) {
    writeFileSync(
      join(folder, 'pages'),
      pages.map(page => JSON.stringify(page)).join(''),
    );
    const gh = join(folder, 'gh');
    writeFileSync(
      gh,
      `#!/bin/sh\necho "$@" > "${folder}/asked"\ncat "${folder}/pages"\nexit ${String(exit)}\n`,
    );
    chmodSync(gh, 0o755);
    return spawnSync('bash', [SCRIPT, 'BlueRival/one', 'main', COMMIT], {
      encoding: 'utf8',
      env: { PATH: `${folder}:${process.env['PATH'] ?? ''}` },
    });
  }

  it('finds the merged pull request on any page', () => {
    const ran = run([
      [pull(3, OTHER, '2026-12-23T00:00:00Z')],
      [pull(2, COMMIT, '2026-12-22T00:00:00Z')],
    ]);

    expect(ran.stderr).toBe('');
    expect(JSON.parse(ran.stdout)).toStrictEqual([
      { number: 2, base: 'main', mergeCommit: COMMIT, head: HEAD },
    ]);
  });

  it('leaves out a pull request that was closed and not merged', () => {
    expect(JSON.parse(run([[pull(2, COMMIT, null)]]).stdout)).toStrictEqual([]);
  });

  it('prints an empty list when no pull request has the commit', () => {
    expect(JSON.parse(run([[]]).stdout)).toStrictEqual([]);
  });

  it('fails when GitHub does not answer', () => {
    expect(run([[]], 1).status).not.toBe(0);
  });
});
