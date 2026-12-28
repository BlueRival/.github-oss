// What happens after a workflow run failed. It is run again by itself when what failed says
// nothing about the code: GitHub found no runner for a job, or npm was slow to show an uploaded
// version. A release that came before its turn waits: the release before it starts it. Any other
// failure waits for a person.

/** The start of GitHub's annotation on a job it cancelled because no runner took it. */
export const RUNNER_LOST = 'The job was not acquired by Runner';

/** The start of the message of publish-npm.sh when it gives up waiting for npm. */
export const NPM_SLOW = 'npm does not show ';

/** The start of the message of release-order.mts when the release before has to go first. */
export const NOT_ITS_TURN = 'The release before this one is not on npm yet';

/** Attempts a run gets in all when GitHub found no runner, the first one included. */
export const MAX_ATTEMPTS = 3;

/** Attempts a run gets in all when npm is slow. GitHub starts no run again more than 50 times. */
export const MAX_NPM_ATTEMPTS = 50;

/** A job that failed or was cancelled, with the messages of its annotations. */
export interface FailedJob {
  readonly name: string;
  readonly annotations: readonly string[];
}

/**
 * rerun: run the failed jobs again. slow: the same, because npm is slow. order: the release
 * before this one starts it. stop: a person has to look.
 */
export interface Decision {
  readonly next: 'rerun' | 'slow' | 'order' | 'stop';
  readonly reason: string;
}

// Only a job that runs no code of the project counts, by its name in publish.yml: any other job
// could print the same message.
const KINDS = [
  { next: 'order', job: 'The tag is a merge', start: NOT_ITS_TURN },
  { next: 'slow', job: 'Publish to npm', start: NPM_SLOW },
  { next: 'rerun', job: '', start: RUNNER_LOST },
] as const;

// Why a job failed, when it is one of the known reasons.
function known({ name, annotations }: FailedJob): Decision | undefined {
  return KINDS.flatMap(({ next, job, start }) => {
    const message = annotations.find(each => each.startsWith(start));
    return message !== undefined && name.endsWith(job)
      ? [{ next, reason: message.split('\n')[0] ?? '' }]
      : [];
  })[0];
}

/** What to do after attempt `attempt` of a run, in which these jobs failed. */
export function decide(
  failed: readonly FailedJob[],
  attempt: number,
): Decision {
  const own = failed.find(job => known(job) === undefined);
  if (own !== undefined) {
    return { next: 'stop', reason: `${own.name} failed on its own` };
  }
  const reasons = failed.flatMap(job => known(job) ?? []);
  const npm = reasons.find(({ next }) => next !== 'rerun');
  if (npm?.next === 'order') {
    return npm;
  }
  if (reasons.length === 0) {
    return {
      next: 'stop',
      reason: 'no job failed because GitHub found no runner',
    };
  }
  const most = npm === undefined ? MAX_ATTEMPTS : MAX_NPM_ATTEMPTS;
  if (attempt >= most) {
    return {
      next: 'stop',
      reason: `the run has had ${String(most)} attempts`,
    };
  }
  return (
    npm ?? {
      next: 'rerun',
      reason: `GitHub found no runner for: ${failed.map(job => job.name).join(', ')}`,
    }
  );
}
