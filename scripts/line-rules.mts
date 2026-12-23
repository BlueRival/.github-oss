// The release lines of a repository. The branch main holds the newest major version, and
// main_v<major> an older one that is still maintained. Everything that differs between lines
// is decided here, from the name of the branch, so no other code names a major version.

import { compare, parseVersion, type Scope } from './release-rules.mts';

/** A release line: the newest one, or the one of an older major version. */
export type Line =
  | { readonly newest: true }
  | { readonly newest: false; readonly major: number };

const OLDER = /^main_v(?<major>0|[1-9]\d{0,5})$/u;

/** The line a branch holds. Throws for a branch that holds none. */
export function lineOf(branch: string): Line {
  if (branch === 'main') {
    return { newest: true };
  }
  const major = OLDER.exec(branch)?.groups?.['major'];
  if (major === undefined) {
    throw new Error(
      `"${branch}" holds no release line. Only main and main_v<major> do.`,
    );
  }
  return { newest: false, major: Number(major) };
}

/** The branch that holds the line of an older major version. */
export function branchOf(major: number): string {
  return `main_v${String(major)}`;
}

/**
 * Throws when the next version does not belong on the line: a major change on the branch of
 * an older major version would take the number of the major version after it.
 */
export function assertOnLine(line: Line, next: string, scope: Scope): void {
  const [major] = parseVersion(next);
  if (!line.newest && major !== line.major) {
    throw new Error(
      `A ${scope} change gives ${next}, which does not belong on ${branchOf(line.major)}. ` +
        'Make a change that breaks existing code on main.',
    );
  }
}

/**
 * The npm tag of a release: latest, or latest-<major> when npm's latest already points at a
 * higher version. npm refuses a tag that reads as a version, such as v3. `latest` is
 * undefined when nothing is published yet.
 */
export function npmTag(version: string, latest?: string): string {
  if (latest === undefined) {
    return 'latest';
  }
  const ours = parseVersion(version);
  const order = compare(ours, parseVersion(latest));
  if (order === 0) {
    throw new Error(`${version} is already on npm`);
  }
  return order > 0 ? 'latest' : `latest-${String(ours[0])}`;
}
