import assert from 'node:assert/strict';
import { describe, it } from 'vitest';
import { admittedBy } from '../scripts/admission-rules.mts';

const HEAD = 'a'.repeat(40);
const OLDER = 'b'.repeat(40);
const BOT = 'bluerival-release-bot[bot]';

describe('admittedBy', () => {
  it('admits an approval by an admin of the head commit', () => {
    assert.equal(
      admittedBy(
        [{ login: 'ada', role: 'admin', commit: HEAD, by: 'review' }],
        { head: HEAD, bot: BOT, fork: false },
      ),
      'ada',
    );
  });

  it('refuses an approval by someone with the write role', () => {
    assert.equal(
      admittedBy(
        [{ login: 'wes', role: 'write', commit: HEAD, by: 'review' }],
        { head: HEAD, bot: BOT, fork: false },
      ),
      undefined,
    );
  });

  it('refuses the roles below admin, and no role at all', () => {
    const approvals = ['maintain', 'triage', 'read', 'none', ''].map(role => ({
      login: `has-${role}`,
      role,
      commit: HEAD,
      by: 'review' as const,
    }));

    assert.equal(
      admittedBy(approvals, { head: HEAD, bot: BOT, fork: false }),
      undefined,
    );
  });

  it('refuses an admin approval of an older commit than the head', () => {
    assert.equal(
      admittedBy(
        [{ login: 'ada', role: 'admin', commit: OLDER, by: 'review' }],
        { head: HEAD, bot: BOT, fork: false },
      ),
      undefined,
    );
  });

  it('refuses the release bot, whatever role it is given', () => {
    assert.equal(
      admittedBy([{ login: BOT, role: 'admin', commit: HEAD, by: 'review' }], {
        head: HEAD,
        bot: BOT,
        fork: false,
      }),
      undefined,
    );
  });

  it('admits the admin among other approvals that do not count', () => {
    assert.equal(
      admittedBy(
        [
          { login: 'wes', role: 'write', commit: HEAD, by: 'review' },
          { login: 'ada', role: 'admin', commit: OLDER, by: 'review' },
          { login: 'grace', role: 'admin', commit: HEAD, by: 'review' },
        ],
        { head: HEAD, bot: BOT, fork: false },
      ),
      'grace',
    );
  });

  it('refuses when there is no approval', () => {
    assert.equal(
      admittedBy([], { head: HEAD, bot: BOT, fork: false }),
      undefined,
    );
  });

  it('admits the label of an admin on a branch of the repository', () => {
    assert.equal(
      admittedBy([{ login: 'ada', role: 'admin', commit: HEAD, by: 'label' }], {
        head: HEAD,
        bot: BOT,
        fork: false,
      }),
      'ada',
    );
  });

  it('refuses a label on a pull request from a fork', () => {
    assert.equal(
      admittedBy([{ login: 'ada', role: 'admin', commit: HEAD, by: 'label' }], {
        head: HEAD,
        bot: BOT,
        fork: true,
      }),
      undefined,
    );
  });

  it.each(['review', 'hand'] as const)(
    'admits a pull request from a fork by %s',
    by => {
      assert.equal(
        admittedBy([{ login: 'ada', role: 'admin', commit: HEAD, by }], {
          head: HEAD,
          bot: BOT,
          fork: true,
        }),
        'ada',
      );
    },
  );
});
