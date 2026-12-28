import assert from 'node:assert/strict';
import { describe, it } from 'vitest';
import {
  type Approval,
  type Asked,
  approvalsThatCount,
  forReleaseManagers,
} from '../scripts/admission-rules.mts';

const HEAD = 'a'.repeat(40);
const OLDER = 'b'.repeat(40);
const BOT = 'bluerival-release-bot[bot]';

// Who gave the first approval that counts.
function admittedBy(
  approvals: readonly Approval[],
  asked: Asked,
): string | undefined {
  return approvalsThatCount(approvals, asked)[0]?.login;
}

describe('approvalsThatCount', () => {
  // The pull request stays in the queue while one of them stands.
  it('gives every approval that counts', () => {
    const label = { login: 'ada', role: 'admin', commit: HEAD, by: 'label' };
    const review = {
      login: 'max',
      role: 'maintain',
      commit: HEAD,
      by: 'review',
    };
    const other = { login: 'wes', role: 'write', commit: HEAD, by: 'review' };

    assert.deepEqual(
      approvalsThatCount([label, other, review] as Approval[], {
        head: HEAD,
        bot: BOT,
        fork: false,
        releaseManagers: true,
      }),
      [label, review],
    );
  });

  it('admits an approval by an admin of the head commit', () => {
    assert.equal(
      admittedBy(
        [{ login: 'ada', role: 'admin', commit: HEAD, by: 'review' }],
        { head: HEAD, bot: BOT, fork: false, releaseManagers: true },
      ),
      'ada',
    );
  });

  it('refuses an approval by someone with the write role', () => {
    assert.equal(
      admittedBy(
        [{ login: 'wes', role: 'write', commit: HEAD, by: 'review' }],
        { head: HEAD, bot: BOT, fork: false, releaseManagers: true },
      ),
      undefined,
    );
  });

  it('refuses the roles below release manager, and no role at all', () => {
    const approvals = ['write', 'triage', 'read', 'none', ''].map(role => ({
      login: `has-${role}`,
      role,
      commit: HEAD,
      by: 'review' as const,
    }));

    assert.equal(
      admittedBy(approvals, {
        head: HEAD,
        bot: BOT,
        fork: false,
        releaseManagers: true,
      }),
      undefined,
    );
  });

  it('refuses an admin approval of an older commit than the head', () => {
    assert.equal(
      admittedBy(
        [{ login: 'ada', role: 'admin', commit: OLDER, by: 'review' }],
        { head: HEAD, bot: BOT, fork: false, releaseManagers: true },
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
        releaseManagers: true,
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
        { head: HEAD, bot: BOT, fork: false, releaseManagers: true },
      ),
      'grace',
    );
  });

  it('refuses when there is no approval', () => {
    assert.equal(
      admittedBy([], {
        head: HEAD,
        bot: BOT,
        fork: false,
        releaseManagers: true,
      }),
      undefined,
    );
  });

  it('admits the label of an admin on a branch of the repository', () => {
    assert.equal(
      admittedBy([{ login: 'ada', role: 'admin', commit: HEAD, by: 'label' }], {
        head: HEAD,
        bot: BOT,
        fork: false,
        releaseManagers: true,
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
        releaseManagers: false,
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
          releaseManagers: false,
        }),
        'ada',
      );
    },
  );
});

describe('admittedBy, for an update that the project approved in advance', () => {
  const LABEL = { login: BOT, role: '', commit: HEAD, by: 'label' as const };
  const LABELED = [LABEL];
  const UPDATE = {
    author: BOT,
    branch: 'update-data',
    pusher: BOT,
    pushed: HEAD,
    approvedUpdates: ['update-data'],
  };
  const ASKED = {
    head: HEAD,
    bot: BOT,
    fork: false,
    releaseManagers: true,
    update: UPDATE,
  };

  it('admits what the bot opened, pushed and labeled on a branch the project names', () => {
    assert.equal(admittedBy(LABELED, ASKED), BOT);
  });

  it.each([
    ['the project names no branch', { approvedUpdates: [] }],
    ['the project names another branch', { approvedUpdates: ['update-docs'] }],
    ['someone else opened it', { author: 'wes' }],
    ['someone else pushed last', { pusher: 'wes' }],
    ['the bot pushed an older commit', { pushed: OLDER }],
  ])('refuses it when %s', (_, change) => {
    assert.equal(
      admittedBy(LABELED, { ...ASKED, update: { ...UPDATE, ...change } }),
      undefined,
    );
  });

  it('refuses it from a fork, on a label of an older commit, and without a label of the bot', () => {
    assert.equal(
      admittedBy(LABELED, { ...ASKED, fork: true, releaseManagers: false }),
      undefined,
    );
    assert.equal(admittedBy([{ ...LABEL, commit: OLDER }], ASKED), undefined);
    assert.equal(
      admittedBy([{ ...LABEL, login: 'wes', role: 'write' }], ASKED),
      undefined,
    );
    assert.equal(admittedBy([{ ...LABEL, by: 'review' }], ASKED), undefined);
    assert.equal(admittedBy([], ASKED), undefined);
  });
});

describe('admittedBy, for a release manager', () => {
  const approve = (by: 'review' | 'label' | 'hand', commit = HEAD) => [
    { login: 'max', role: 'maintain', commit, by },
  ];
  const INTERNAL = { head: HEAD, bot: BOT, fork: false, releaseManagers: true };
  const FORK = { ...INTERNAL, fork: true };

  it.each(['review', 'label', 'hand'] as const)(
    'admits internal work on a branch of the repository by %s',
    by => {
      assert.equal(admittedBy(approve(by), INTERNAL), 'max');
    },
  );

  it('admits internal work from a fork by review, and not by label', () => {
    assert.equal(admittedBy(approve('review'), FORK), 'max');
    assert.equal(admittedBy(approve('label'), FORK), undefined);
  });

  it.each(['review', 'label', 'hand'] as const)(
    'refuses what only an owner may approve, by %s',
    by => {
      assert.equal(
        admittedBy(approve(by), { ...INTERNAL, releaseManagers: false }),
        undefined,
      );
    },
  );

  it('refuses an approval of an older commit than the head', () => {
    assert.equal(admittedBy(approve('review', OLDER), INTERNAL), undefined);
  });
});

describe('forReleaseManagers', () => {
  const BRANCH = {
    fork: false,
    branch: 'fix',
    authorRole: 'none',
    stable: false,
  };
  const FORK = { ...BRANCH, fork: true, branch: 'fork/7' };

  it('is a branch of the repository, which only internal people can push', () => {
    assert.equal(forReleaseManagers(BRANCH), true);
  });

  it.each(['triage', 'write', 'maintain', 'admin'])(
    'is a fork of an author with the role %s, which the public never has',
    authorRole => {
      assert.equal(forReleaseManagers({ ...FORK, authorRole }), true);
    },
  );

  it.each(['read', 'none', ''])(
    'is not a fork of an author with the role "%s"',
    authorRole => {
      assert.equal(forReleaseManagers({ ...FORK, authorRole }), false);
    },
  );

  // The queue copies the commits of a fork to a branch named fork/<number>.
  it('is not a branch that carries the commits of a fork', () => {
    assert.equal(
      forReleaseManagers({ ...BRANCH, branch: 'fork/7', authorRole: 'admin' }),
      false,
    );
  });

  it('is not the release of 1.0.0, which an owner decides', () => {
    assert.equal(forReleaseManagers({ ...BRANCH, stable: true }), false);
  });
});
