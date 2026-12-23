// How a time compares with its limit in .github/pipeline.json. The limit only comes down: when
// the time is a whole minute less than it, the report says how far. Over the limit is a warning
// and never a failure: these times depend on GitHub and npm, not only on the code, and a clock
// may only end a step that hangs.

const SETTINGS_FILE = '.github/pipeline.json';

const SECONDS_PER_MINUTE = 60;

export interface RatchetReport {
  readonly level: 'warning' | 'notice';
  readonly text: string;
}

const minutes = (seconds: number): string =>
  (seconds / SECONDS_PER_MINUTE).toFixed(1);

/** What `what` taking `seconds` says against the limit, in minutes. */
export function ratchetReport(
  what: string,
  seconds: number,
  limitMinutes: number,
): RatchetReport {
  const took = `${what} took ${minutes(seconds)} minutes`;
  if (seconds > limitMinutes * SECONDS_PER_MINUTE) {
    return {
      level: 'warning',
      text: `${took}, over the limit of ${String(limitMinutes)} minutes in ${SETTINGS_FILE}.`,
    };
  }
  const lower = Math.ceil(seconds / SECONDS_PER_MINUTE);
  if (lower < limitMinutes) {
    return {
      level: 'notice',
      text: `${took}. The limit in ${SETTINGS_FILE} can come down from ${String(limitMinutes)} to ${String(lower)} minutes.`,
    };
  }
  return {
    level: 'notice',
    text: `${took}, within the limit of ${String(limitMinutes)} minutes in ${SETTINGS_FILE}.`,
  };
}
