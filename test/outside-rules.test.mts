import assert from 'node:assert/strict';
import { describe, it } from 'vitest';
import {
  type FinishedCheck,
  GROUP,
  MOST_REOPENED,
  OUTSIDE,
  OUTSIDE_CHECKS,
  type OutsideCheck,
  partsDown,
  readinessWithOutside,
  type StatusPage,
} from '../scripts/outside-rules.mts';

const SONAR = 'SonarCloud Code Analysis';
const SOCKET = 'Socket Security: Pull Request Alerts';
const ALL = Object.values(OUTSIDE);
const REQUIRED = ['Test', 'Version', OUTSIDE_CHECKS];

// This turn began at 18:00, and Test finished at 18:05.
const SINCE = '2026-12-21T18:00:00Z';
const TESTED = '2026-12-21T18:05:00Z';

function check(
  name: string,
  bucket = 'pass',
  completedAt = TESTED,
): FinishedCheck {
  return { name, bucket, startedAt: SINCE, completedAt, link: '' };
}

const INSIDE = [check('Test'), check('Version', 'pass', SINCE)];

// The queue reopened the pull request as often as it may, unless a test says otherwise.
function at(
  time: string,
  checks: readonly FinishedCheck[],
  {
    since = SINCE,
    reopened = MOST_REOPENED,
    asked = SINCE,
  }: { since?: string; reopened?: number; asked?: string } = {},
) {
  return readinessWithOutside(REQUIRED, checks, {
    since,
    rerun: false,
    reopened,
    asked,
    outside: ALL,
    now: Date.parse(`2026-12-21T${time}Z`),
  });
}

function outside(name: string): OutsideCheck {
  const found = ALL.find(each => each.check === name);
  assert.ok(found !== undefined);
  return found;
}

describe('readinessWithOutside', () => {
  it('is ready when the outside checks passed too', () => {
    assert.deepEqual(at('18:06:00', [...INSIDE, check(SONAR), check(SOCKET)]), {
      state: 'ready',
    });
  });

  it('fails on an outside check that failed, however late it is', () => {
    assert.deepEqual(at('23:00:00', [...INSIDE, check(SONAR, 'fail')]), {
      state: 'failed',
      failed: [SONAR],
    });
  });

  it('waits for an outside check until 15 minutes after the last other check', () => {
    assert.deepEqual(at('18:19:59', [...INSIDE, check(SOCKET)]), {
      state: 'wait',
      waiting: [SONAR],
    });
  });

  it.each([
    ['has not reported', [...INSIDE, check(SOCKET)]],
    [
      'is still pending',
      [...INSIDE, check(SOCKET), check(SONAR, 'pending', '')],
    ],
  ])('calls an outside check late after that when it %s', (_, checks) => {
    assert.deepEqual(at('18:20:00', checks), {
      state: 'late',
      late: [outside(SONAR)],
    });
  });

  it('names every outside check that is late', () => {
    assert.deepEqual(at('18:20:00', INSIDE), {
      state: 'late',
      late: [outside(SONAR), outside(SOCKET)],
    });
  });

  it('waits when a check of our own is missing too, however long it takes', () => {
    assert.deepEqual(at('23:00:00', [check('Version'), check(SOCKET)]), {
      state: 'wait',
      waiting: ['Test', SONAR],
    });
  });

  it('counts the 15 minutes from the start of the turn when the other checks are older', () => {
    const checks = [...INSIDE, check(SOCKET)];
    const LATER = { since: '2026-12-21T20:00:00Z' };

    assert.equal(at('20:14:59', checks, LATER).state, 'wait');
    assert.equal(at('20:15:00', checks, LATER).state, 'late');
  });

  it('never merges on a list that requires nothing but the outside checks', () => {
    const readiness = readinessWithOutside([OUTSIDE_CHECKS], [], {
      since: SINCE,
      rerun: false,
      reopened: 0,
      asked: SINCE,
      outside: ALL,
      now: Date.parse('2026-12-21T23:00:00Z'),
    });

    assert.deepEqual(readiness, { state: 'wait', waiting: [SONAR, SOCKET] });
  });

  it('leaves the outside checks alone on a branch that does not require them', () => {
    const readiness = readinessWithOutside(['Test'], [check('Test')], {
      since: SINCE,
      rerun: false,
      reopened: 0,
      asked: SINCE,
      outside: ALL,
      now: Date.parse(TESTED),
    });

    assert.deepEqual(readiness, { state: 'ready' });
  });
});

describe('readinessWithOutside, on an outside check that never reported', () => {
  const MISSING = [...INSIDE, check(SOCKET)];

  // The tests before the first reopen may take long, and that time does not count for the next.
  it.each([
    [0, SINCE, '18:01:59', '18:02:00'],
    [1, '2026-12-21T18:10:00Z', '18:11:59', '18:12:00'],
    [2, '2026-12-21T18:12:00Z', '18:13:59', '18:14:00'],
  ])(
    'after %i reopens, asked last at %s, reopens only 2 minutes after that',
    (reopened, asked, before, due) => {
      assert.equal(at(before, MISSING, { reopened, asked }).state, 'wait');
      assert.deepEqual(at(due, MISSING, { reopened, asked }), {
        state: 'reopen',
        missing: [outside(SONAR)],
      });
    },
  );

  it('only waits after the last time', () => {
    assert.equal(at('18:19:59', MISSING, { reopened: 3 }).state, 'wait');
  });

  it.each([
    ['one of our own has not reported', [check('Version'), check(SOCKET)]],
    [
      'one of our own is still running',
      [check('Version'), check('Test', 'pending', ''), check(SOCKET)],
    ],
    [
      'another outside check is still running',
      [...INSIDE, check(SOCKET, 'pending', '')],
    ],
    [
      'it is running itself',
      [...INSIDE, check(SOCKET), check(SONAR, 'pending', '')],
    ],
  ])(
    'waits while %s, because a reopen starts every check again',
    (_, checks) => {
      assert.equal(at('18:10:00', checks, { reopened: 0 }).state, 'wait');
    },
  );
});

function part(id: string, name: string, status: string, group?: string) {
  return { id, name, status, [GROUP]: group ?? null };
}

// The status page of SonarQube, which lists its cloud in the EU and in the US.
function sonarPage(eu: string, us: string): StatusPage {
  return {
    components: [
      part('1', 'SonarQube Cloud EU', eu),
      part('2', 'SonarQube Cloud US', us),
      part('3', 'Automatic Analysis', eu, '1'),
      part('4', 'Automatic Analysis', us, '2'),
      part('5', 'Billing and Subscription', 'major_outage', '2'),
    ],
  };
}

describe('partsDown', () => {
  it('names the part we use, and how it is, when it does not work', () => {
    assert.deepEqual(
      partsDown(
        outside(SONAR),
        sonarPage('operational', 'degraded_performance'),
      ),
      ['Automatic Analysis: degraded_performance'],
    );
  });

  it('is empty when only parts we do not use are down', () => {
    assert.deepEqual(
      partsDown(outside(SONAR), sonarPage('major_outage', 'operational')),
      [],
    );
  });

  it('is empty when the page does not list the part', () => {
    assert.deepEqual(partsDown(outside(SOCKET), { components: [] }), []);
  });
});
