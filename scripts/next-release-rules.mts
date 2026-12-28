// What comes after a release is on npm. Releases are published in the order of their versions
// (release-order.mts), so one whose turn came too early stopped, and the release before it starts
// it.

import {
  compare,
  highestVersion,
  isRelease,
  parseVersion,
} from './release-rules.mts';

/** The version just above `version` among the tagged ones, when it is not on npm. */
export function unpublishedSuccessor(
  version: string,
  tagged: readonly string[],
  published: readonly string[],
): string | undefined {
  const current = parseVersion(version);
  const next = tagged
    .filter(isRelease)
    .map(parseVersion)
    .filter(each => compare(each, current) > 0)
    .toSorted(compare)[0]
    ?.join('.');
  return next === undefined || published.includes(next) ? undefined : next;
}

/**
 * The tagged versions that npm still has to get: those above everything it has of their major
 * version. A version below was left out long ago, and npm never gets it.
 */
export function behind(
  tagged: readonly string[],
  published: readonly string[],
): readonly string[] {
  const releases = published.filter(isRelease);
  const majorOf = (version: string): number => parseVersion(version)[0];
  const newest = majorOf(highestVersion(releases));
  return tagged.filter(isRelease).filter(version => {
    const major = majorOf(version);
    const line = releases.filter(each => majorOf(each) === major);
    return line.length === 0
      ? major > newest
      : compare(parseVersion(version), parseVersion(highestVersion(line))) > 0;
  });
}
