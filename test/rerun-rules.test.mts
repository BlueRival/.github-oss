import assert from 'node:assert/strict';
import { describe, it } from 'vitest';
import {
  MAX_ATTEMPTS,
  MAX_NPM_ATTEMPTS,
  NOT_ITS_TURN,
  NPM_SLOW,
  RUNNER_LOST,
  decide,
} from '../scripts/rerun-rules.mts';

// GitHub's own annotations on a job it cancelled because no runner took it.
const LOST = [
  `${RUNNER_LOST} of type hosted even after multiple attempts`,
  'Due to capacity constraints, jobs targeting macOS arm64 runners may experience longer queue times.',
];

describe('decide', () => {
  it('runs the failed jobs again when GitHub found no runner for every one of them', () => {
    assert.deepEqual(
      decide(
        [
          { name: 'Real run / macOS arm64, Node 22', annotations: LOST },
          { name: 'Real run / macOS arm64, Node 24', annotations: LOST },
        ],
        1,
      ),
      {
        next: 'rerun',
        reason:
          'GitHub found no runner for: Real run / macOS arm64, Node 22, Real run / macOS arm64, Node 24',
      },
    );
  });

  it('does not when a job failed on its own, even beside a job without a runner', () => {
    assert.deepEqual(
      decide(
        [
          { name: 'Real run / macOS arm64, Node 22', annotations: LOST },
          {
            name: 'Test (Node 24)',
            annotations: ['Process completed with exit code 1.'],
          },
        ],
        1,
      ),
      { next: 'stop', reason: 'Test (Node 24) failed on its own' },
    );
  });

  it('does not when nothing failed, for example when a person cancelled the run', () => {
    assert.deepEqual(decide([], 1), {
      next: 'stop',
      reason: 'no job failed because GitHub found no runner',
    });
  });

  it(`does not once the run has had ${String(MAX_ATTEMPTS)} attempts`, () => {
    const jobs = [
      { name: 'Real run / macOS arm64, Node 26', annotations: LOST },
    ];
    assert.equal(decide(jobs, MAX_ATTEMPTS - 1).next, 'rerun');
    assert.deepEqual(decide(jobs, MAX_ATTEMPTS), {
      next: 'stop',
      reason: `the run has had ${String(MAX_ATTEMPTS)} attempts`,
    });
  });

  const slow = {
    name: 'OSS / Release / Publish to npm',
    annotations: [
      'Process completed with exit code 1.',
      `${NPM_SLOW}demo@1.2.3 yet.`,
    ],
  };

  it('runs a release again while npm is slow, as often as GitHub allows', () => {
    const again = { next: 'slow', reason: `${NPM_SLOW}demo@1.2.3 yet.` };

    assert.deepEqual(decide([slow], 1), again);
    assert.deepEqual(decide([slow], MAX_NPM_ATTEMPTS - 1), again);
    assert.equal(decide([slow], MAX_NPM_ATTEMPTS).next, 'stop');
  });

  it('leaves a release that came before its turn to the one before it', () => {
    const early = {
      name: 'OSS / Release / The tag is a merge',
      annotations: [`${NOT_ITS_TURN}: 1.2.2.`],
    };

    assert.deepEqual(decide([early], MAX_NPM_ATTEMPTS), {
      next: 'order',
      reason: `${NOT_ITS_TURN}: 1.2.2.`,
    });
  });

  it('believes neither message in a job that runs code of the project', () => {
    const messages = [`${NPM_SLOW}demo@1.2.3 yet.`, `${NOT_ITS_TURN}: 1.2.2.`];

    assert.equal(
      decide([{ name: 'Check / Test (Node 24)', annotations: messages }], 1)
        .next,
      'stop',
    );
  });

  it('stops when another job failed beside a slow npm', () => {
    assert.equal(
      decide([slow, { name: 'GitHub release', annotations: [] }], 1).next,
      'stop',
    );
  });
});
