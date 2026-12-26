// Versions that are plain numbers: 1, 2, 3. They are in no file. The number tags of the
// repository are the versions, and the tag of the next one is chosen here.

const NUMBER = /^[1-9]\d{0,8}$/u;

/** Whether a tag is a version of a project whose versions are numbers. */
export function isNumberTag(tag: string): boolean {
  return NUMBER.test(tag);
}

/** The number after the highest one among the tags, and 1 when there is none. */
export function nextNumber(tags: readonly string[]): string {
  return String(Math.max(0, ...tags.filter(isNumberTag).map(Number)) + 1);
}

/** Why a commit may get a number: a merge, or a message from another repository. */
export interface Occasion {
  /** The tags that point at the commit already. */
  readonly here: readonly string[];
  /** The name of the message that started the run, or empty after a merge. */
  readonly message: string;
  /** The messages that make a release, from the settings. */
  readonly releaseOn: readonly string[];
}

/**
 * Whether the commit gets a number. A merge gets one, once. A message that the settings name
 * gets one each time, because it stands for something new outside this repository.
 */
export function getsNumber({ here, message, releaseOn }: Occasion): boolean {
  return message === '' ? !here.some(isNumberTag) : releaseOn.includes(message);
}
