// The one result of a stage. GitHub counts a skipped job as passed, so a stage that only
// listed its jobs could be merged without them. Here every job must have succeeded, except
// one the settings leave out on purpose.

/** How a job ended, as GitHub's `needs` context says it. */
export interface JobResult {
  readonly result: 'success' | 'failure' | 'cancelled' | 'skipped';
}

/** What keeps the stage from passing, one text for each job. Empty when it passed. */
export function notPassed(
  jobs: Readonly<Record<string, JobResult>>,
  leftOut: readonly string[],
): readonly string[] {
  const entries = Object.entries(jobs);
  if (entries.length === 0) {
    return ['no job ran'];
  }
  return entries
    .filter(
      ([name, { result }]) =>
        result !== 'success' &&
        !(result === 'skipped' && leftOut.includes(name)),
    )
    .map(([name, { result }]) => `${name}: ${result}`);
}
