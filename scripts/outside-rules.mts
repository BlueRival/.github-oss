// The required checks that come from outside companies, and when the release queue merges
// without one. A service that is down never reports its check, and a release must not wait for
// another company's repair.
//
// The rule set of the branch does not name these checks. It requires OUTSIDE_CHECKS in their
// place, which only the queue sets, so nobody merges around them by hand. A check here that
// failed always ends the turn. One that has not reported holds the merge until all of this is
// true: every other required check has passed, GRACE_MS have gone by since the last of them,
// and the status page of its company says that the service is not working as it should.
//
// The app behind a check can also miss a commit: SonarQube Cloud reads the pull request right
// after a push, when GitHub may still show the commit before it. Its check then never reports,
// although the service works. When such checks are all that is missing, the queue closes and
// reopens the pull request, which makes the app read it again.

import { z } from 'zod';
import {
  type Check,
  mergeReadiness,
  type Readiness,
  type Turn,
} from './merge-rules.mts';

/** The check the queue sets once the outside checks let the pull request merge. */
export const OUTSIDE_CHECKS = 'Outside checks';

// How long an outside check gets after every other check has passed: 15 minutes.
const GRACE_MS = 900_000;

/** How many times the queue reopens a pull request in one turn. */
export const MOST_REOPENED = 3;

// From the start of a turn to the first reopen, and from each reopen to the next: 2 minutes.
const BETWEEN_REOPENS_MS = 120_000;

const MAX_TEXT = 200;
const MAX_PARTS = 500;

/** A part of a service, as the status page of its company names it. */
interface Part {
  readonly name: string;
  /** The name of the group the part is listed under, when the page has more than one. */
  readonly group?: string;
}

/** A required check that another company reports. */
export interface OutsideCheck {
  readonly check: string;
  /** The summary of the status page, in the format of Atlassian Statuspage. */
  readonly page: string;
  /** The parts that must work for the check to report. */
  readonly parts: readonly Part[];
}

export const OUTSIDE = {
  sonarcloud: {
    check: 'SonarCloud Code Analysis',
    page: 'https://status.sonarqube.com/api/v2/summary.json',
    parts: [{ name: 'Automatic Analysis', group: 'SonarQube Cloud US' }],
  },
  socket: {
    check: 'Socket Security: Pull Request Alerts',
    page: 'https://status.socket.dev/api/v2/summary.json',
    parts: [{ name: 'Socket for GitHub' }, { name: 'Socket API' }],
  },
} as const satisfies Readonly<Record<string, OutsideCheck>>;

// The field of a status page that holds the id of the group a part is listed under.
export const GROUP = 'group_id';

/** The part of a status page that says how each part of the service is. */
export const statusPageSchema = z.object({
  components: z
    .array(
      z
        .object({
          id: z.string().max(MAX_TEXT),
          name: z.string().max(MAX_TEXT),
          status: z.string().max(MAX_TEXT),
          [GROUP]: z.string().max(MAX_TEXT).nullable(),
        })
        .readonly(),
    )
    .max(MAX_PARTS)
    .readonly(),
});

export type StatusPage = Readonly<z.infer<typeof statusPageSchema>>;

/** The parts of the service behind a check that the page says are not working as they should. */
export function partsDown(
  { parts }: OutsideCheck,
  { components }: StatusPage,
): readonly string[] {
  const groupOf = new Map(components.map(each => [each.id, each.name]));
  return parts.flatMap(part =>
    components
      .filter(
        each =>
          each.name === part.name &&
          (part.group === undefined ||
            groupOf.get(each[GROUP] ?? '') === part.group) &&
          each.status !== 'operational',
      )
      .map(each => `${each.name}: ${each.status}`),
  );
}

/** A check with the time it finished. */
export interface FinishedCheck extends Check {
  readonly completedAt: string;
}

/** A turn of the queue, as far as the outside checks go. */
export interface OutsideTurn extends Turn {
  readonly now: number;
  /** How many times the queue reopened the pull request in this turn. */
  readonly reopened: number;
  /** When the outside checks were last asked: at the last reopen, or when this turn began. */
  readonly asked: string;
  /** The outside checks of this project. */
  readonly outside: readonly OutsideCheck[];
}

/**
 * late: only outside checks are missing, and they had their time.
 * reopen: only outside checks are missing, these never reported, and it is time to ask again.
 */
export type OutsideReadiness =
  | Readiness
  | { readonly state: 'late'; readonly late: readonly OutsideCheck[] }
  | { readonly state: 'reopen'; readonly missing: readonly OutsideCheck[] };

// Whether the outside checks had their time by `now`: it runs from the last of the other
// checks to finish, and never from before this turn. A time that cannot be read is left out.
function hadTheirTime(
  finished: readonly string[],
  { since, now }: OutsideTurn,
): boolean {
  const times = [since, ...finished]
    .map(each => Date.parse(each))
    .filter(each => !Number.isNaN(each));
  return now - Math.max(...times) >= GRACE_MS;
}

// Whether it is time to reopen the pull request once more.
function reopenDue({ asked, now, reopened }: OutsideTurn): boolean {
  return (
    reopened < MOST_REOPENED && now - Date.parse(asked) >= BETWEEN_REOPENS_MS
  );
}

// What to do when only outside checks are missing.
function withoutOutside(
  waiting: readonly OutsideCheck[],
  checks: readonly FinishedCheck[],
  turn: OutsideTurn,
): OutsideReadiness {
  const names = new Set(turn.outside.map(each => each.check));
  const finished = checks
    .filter(each => !names.has(each.name))
    .map(each => each.completedAt);
  if (hadTheirTime(finished, turn)) {
    return { state: 'late', late: waiting };
  }
  const reported = new Set(checks.map(each => each.name));
  return reopenDue(turn) && waiting.every(each => !reported.has(each.check))
    ? { state: 'reopen', missing: waiting }
    : { state: 'wait', waiting: waiting.map(each => each.check) };
}

/** mergeReadiness, with the outside checks in place of OUTSIDE_CHECKS where that is required. */
export function readinessWithOutside(
  required: readonly string[],
  checks: readonly FinishedCheck[],
  turn: OutsideTurn,
): OutsideReadiness {
  if (!required.includes(OUTSIDE_CHECKS)) {
    return mergeReadiness(required, checks, turn);
  }
  const inside = required.filter(name => name !== OUTSIDE_CHECKS);
  const names = turn.outside.map(each => each.check);
  const readiness = mergeReadiness([...inside, ...names], checks, turn);
  if (readiness.state !== 'wait') {
    return readiness;
  }
  const waiting = turn.outside.filter(each =>
    readiness.waiting.includes(each.check),
  );
  const onlyOutside =
    inside.length > 0 && waiting.length === readiness.waiting.length;
  const counted = checks.filter(each =>
    [...inside, ...names].includes(each.name),
  );
  return onlyOutside ? withoutOutside(waiting, counted, turn) : readiness;
}
