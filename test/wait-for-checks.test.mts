import { spawnSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

const SCRIPT = fileURLToPath(
  new URL('../scripts/wait-for-checks.sh', import.meta.url),
);

// What gh prints on 2026-12-27 when GitHub's answer is empty.
const EMPTY = 'unexpected end of JSON input';

// What the mock of gh does with each kind of call. It leaves the first `fail` calls of a kind
// without an answer.
interface Github {
  readonly bucket?: string;
  /** The approvals that let the pull request 5 of a fork in, which the pull request 7 carries. */
  readonly approvals?: string;
  /** What happened last to the label, and the reviews that approve. */
  readonly label?: string;
  readonly reviews?: string;
  readonly fail?: Readonly<Record<string, number>>;
}

const GH = `#!/bin/bash
cd "$(dirname "$0")"
case "$1 $2" in
  "pr view") kind=view answer="OPEN tip" ;;
  "pr checks") kind=checks answer="$(cat checks.json)" ;;
  *) case "$*" in
    *issues/5/events*) kind=label answer="$(cat label)" ;;
    *pulls/5/reviews*) kind=reviews answer="$(cat reviews)" ;;
    *rules/branches*) kind=rules answer='["Test"]' ;;
    *actions/runs*) kind=runs answer='[]' ;;
    *statuses/tip*) kind=status answer='{}' ;;
  esac ;;
esac
echo "$kind" >> calls
if [ "$(grep -c "^$kind$" calls)" -le "$(cat "fail_$kind" 2>/dev/null || echo 0)" ]; then
  echo '${EMPTY}' >&2
  exit 1
fi
echo "$answer"
`;

describe('wait-for-checks.sh', () => {
  let folder = '';

  beforeEach(() => {
    folder = mkdtempSync(join(tmpdir(), 'wait-for-checks-'));
  });
  afterEach(() => {
    rmSync(folder, { recursive: true });
  });

  function wait({
    bucket = 'pass',
    approvals = 'label ada',
    label = 'labeled ada',
    reviews = '',
    fail = {},
  }: Github) {
    writeFileSync(join(folder, 'label'), label);
    writeFileSync(join(folder, 'reviews'), reviews);
    writeFileSync(join(folder, 'gh'), GH, { mode: 0o755 });
    writeFileSync(join(folder, 'output'), '');
    writeFileSync(
      join(folder, 'checks.json'),
      JSON.stringify([
        {
          name: 'Test',
          bucket,
          startedAt: '2026-12-28T10:00:00Z',
          completedAt: '2026-12-28T10:01:00Z',
          link: 'https://example.com/check',
        },
      ]),
    );
    for (const [kind, times] of Object.entries(fail)) {
      writeFileSync(join(folder, `fail_${kind}`), String(times));
    }
    const { status, stdout } = spawnSync('bash', [SCRIPT], {
      encoding: 'utf8',
      env: {
        PATH: `${folder}:${process.env['PATH'] ?? ''}`,
        WAIT: '0',
        GITHUB_OUTPUT: join(folder, 'output'),
        REPO: 'demo/one',
        PULL_REQUEST: '7',
        AUTHOR: 'alice',
        BASE_BRANCH: 'main',
        TIP: 'tip',
        OLD: 'old',
        SINCE: '2026-12-28T09:59:00Z',
        OUTSIDE: '[]',
        BOT_TOKEN: 'none',
        APPROVED_PULL_REQUEST: '5',
        APPROVED_HEAD: 'old',
        APPROVALS: approvals,
      },
    });
    return {
      status,
      stdout,
      output: readFileSync(join(folder, 'output'), 'utf8'),
    };
  }

  const READY = { status: 0, stdout: '', output: 'ready=true\nmissing=\n' };

  // An empty answer took a pull request out of the queue on 2026-12-27.
  it.each(['view', 'label', 'rules', 'runs', 'checks', 'status'])(
    'goes on when the first answer to "%s" is empty',
    kind => {
      expect(wait({ fail: { [kind]: 1 } })).toStrictEqual(READY);
    },
  );

  const WITHDRAWN = {
    status: 0,
    stdout: '::notice::Not merged: the approval was withdrawn.\n',
    output: 'withdrawn=true\n',
  };

  it.each([
    ['the label was taken off', { label: 'unlabeled ada' }],
    ['somebody else added the label again', { label: 'labeled wes' }],
    ['the review was dismissed', { approvals: 'review max' }],
    [
      'the review is of another commit',
      { approvals: 'review max', reviews: 'max older' },
    ],
  ])('leaves the queue when %s', (_, github) => {
    expect(wait(github)).toStrictEqual(WITHDRAWN);
  });

  it.each([
    ['a review alone', { approvals: 'review max', reviews: 'max old' }],
    [
      'the review when the label is off',
      {
        approvals: 'label ada\nreview max',
        label: 'unlabeled ada',
        reviews: 'max old',
      },
    ],
    ['a start by hand', { approvals: 'hand ada', label: '' }],
  ])('stays in the queue for %s', (_, github) => {
    expect(wait(github)).toStrictEqual(READY);
  });

  it('fails when GitHub gives no answer 5 times', () => {
    expect(wait({ fail: { view: 5 } })).toMatchObject({
      status: 1,
      output: '',
    });
  });

  it('fails at once when a required check failed', () => {
    const { status, stdout, output } = wait({ bucket: 'fail' });

    expect({ status, output }).toStrictEqual({ status: 1, output: '' });
    expect(stdout).toContain('Not merged: required checks failed: Test');
  });
});
