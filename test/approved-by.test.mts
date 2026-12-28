import { spawnSync } from 'node:child_process';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

const SCRIPT = fileURLToPath(
  new URL('../scripts/approved-by.sh', import.meta.url),
);

// A mock of gh. alice is an owner, and GitHub finds no other account. The first question about a
// role gets no answer. The label was added by bob, then by alice, and carol approved in a review.
const GH = `#!/bin/bash
cd "$(dirname "$0")"
case "$*" in
  *collaborators/alice/*)
    if [ ! -e asked ] || [ -e silent ]; then touch asked; echo 'unexpected end of JSON input' >&2; exit 1; fi
    echo admin ;;
  *collaborators/*) echo 'gh: Not Found (HTTP 404)' >&2; exit 1 ;;
  *issues/7/events*) printf 'labeled bob\\nunlabeled bob\\nlabeled alice\\n' ;;
  *pulls/7/reviews*) echo 'carol head' ;;
esac
`;

describe('approved-by.sh', () => {
  let folder = '';

  beforeEach(() => {
    folder = mkdtempSync(join(tmpdir(), 'approved-by-'));
  });
  afterEach(() => {
    rmSync(folder, { recursive: true });
  });

  function approvedBy(labels: readonly string[]) {
    writeFileSync(join(folder, 'gh'), GH, { mode: 0o755 });
    writeFileSync(
      join(folder, 'pull-request.json'),
      JSON.stringify({
        labels: labels.map(name => ({ name })),
        author: { login: 'dave' },
      }),
    );
    const { status, stdout } = spawnSync('bash', [SCRIPT], {
      encoding: 'utf8',
      env: {
        PATH: `${folder}:${process.env['PATH'] ?? ''}`,
        WAIT: '0',
        REPO: 'demo/one',
        PULL_REQUEST: '7',
        PULL_REQUEST_FILE: join(folder, 'pull-request.json'),
        HEAD: 'head',
        FORK: 'false',
        BRANCH: 'topic',
        BASE_BRANCH: 'main',
        EVENT: 'workflow_run',
        RANG_BY: 'pull_request',
        APPROVED_ON: 'head',
        ACTOR: '',
        STABLE: 'false',
        BOT_NAME: 'release-bot[bot]',
      },
    });
    return { status, stdout };
  }

  // A lost answer about the role once counted as "no role", so the approval was refused.
  it('names the owner who added the label, also when an answer gets lost', () => {
    expect(approvedBy(['release'])).toStrictEqual({
      status: 0,
      stdout: 'label alice\n',
    });
  });

  it('names nobody when the label is off and no reviewer may approve', () => {
    expect(approvedBy([])).toStrictEqual({ status: 0, stdout: '' });
  });

  it('fails, and does not say no, when GitHub never says the role', () => {
    writeFileSync(join(folder, 'silent'), '');
    expect(approvedBy(['release'])).toStrictEqual({ status: 1, stdout: '' });
  });
});
