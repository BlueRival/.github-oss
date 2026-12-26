// Makes the checked out pull request branch ready to merge: it puts the branch on top of
// its target branch as it is now, without the version commits it held, and adds one commit
// last that sets the version that follows the version of the target, and writes that
// version's entries into the change logs. The release queue runs it right before the merge,
// one pull request at a time. It commits and never pushes, so the caller decides when the
// result is published. It resets the working tree, so run it in a clean clone.
//
//   node set-version.mts <scope>             set the version (needs BOT_NAME and BOT_EMAIL)
//   node set-version.mts stable              set 1.0.0, on a project in version 0
//   node set-version.mts --preview <scope>   only print the version a merge now would get
//
// VERSION_FILE names the file that holds the version: package.json, or VERSION.
// BASE_REF names the target branch as this clone knows it. BODY is the description of the
// pull request: its section "## Change log" lists the entries. DEFAULT_ENTRY is the entry
// of an author that cannot write that section. Both are text that anyone can write, so they
// travel in the environment and never in a command line. Run inside the repository.

import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { z } from 'zod';
import {
  baseRefOf,
  botOf,
  git,
  gitSucceeds,
  identity,
  type Bot,
  type Environment,
} from './git.mts';
import {
  highestVersion,
  nextVersion,
  parseManifest,
  parseStep,
  parseVersion,
  readChangeLog,
  withRelease,
  type Release,
  type Step,
} from './release-rules.mts';
import { assertOnLine, lineOf } from './line-rules.mts';
import { parseWith } from './parse.mts';
import { rebuildBranch } from './rebuild-branch.mts';

// The file that holds the version, and what is written with it. npm owns the format of the
// package files. VERSION is a text file with the version and nothing else.
const versionFileSchema = z.object({
  VERSION_FILE: z
    .enum(['package.json', 'VERSION', 'number'])
    .default('package.json'),
});

// A number is in no file: the Tag stage chooses it after the merge (number-rules.mts).
type VersionFile = Exclude<
  z.output<typeof versionFileSchema>['VERSION_FILE'],
  'number'
>;

const WRITTEN: Readonly<Record<VersionFile, readonly string[]>> = {
  'package.json': ['package.json', 'package-lock.json'],
  VERSION: ['VERSION'],
};

// The two files that list the releases, newest first, and what each starts with. They hold
// the same entries: CHANGELOG.md for a reader of the repository, and the release history of
// the project's page on the website. Only this script writes them.
const CHANGE_LOGS = [
  { file: 'CHANGELOG.md', start: '# Change log\n', inside: '.' },
  { file: 'site/pages/overview/history.md', start: '', inside: 'site' },
] as const;

// The change logs this repository has: one without a page on the website has no history there.
function changeLogsOf(
  repo: string,
): readonly { readonly file: string; readonly start: string }[] {
  return CHANGE_LOGS.filter(each => existsSync(join(repo, each.inside)));
}

// Generous: longer than a description is, and longer than an entry is.
const MAX_BODY_LENGTH = 100_000;
const MAX_ENTRY_LENGTH = 1000;

// Where the change log entries come from. A pull request without a description has an
// empty BODY. The environment holds much more, which passes.
const changeLogEnvironmentSchema = z.object({
  BODY: z.string().max(MAX_BODY_LENGTH).default(''),
  DEFAULT_ENTRY: z.string().max(MAX_ENTRY_LENGTH).default(''),
});

const USAGE =
  'usage: set-version.mts [--preview] <revision|minor|major|stable>';

/**
 * What setVersion works on: a repository, its target branch, the scope, the bot, the change
 * log entries of the change, and the day, as yyyy-mm-dd.
 */
export interface VersionChange {
  readonly repo: string;
  readonly baseRef: string;
  /** The file that holds the version. */
  readonly versionFile: VersionFile;
  /** The scope of the change, or stable for 1.0.0. */
  readonly scope: Step;
  readonly bot: Bot;
  readonly entries: readonly string[];
  readonly today: string;
}

/** What setVersion did: the version the branch holds, and whether that took a commit. */
export interface VersionSet {
  readonly version: string;
  readonly committed: boolean;
}

// The version in the version file of the target branch. A new project has no such file on its
// target before its first pull request is merged.
function heldVersion(
  repo: string,
  baseRef: string,
  versionFile: VersionFile,
): string {
  const file = `${baseRef}:${versionFile}`;
  if (git(repo, ['ls-tree', '--name-only', baseRef, versionFile]) === '') {
    return '0.0.0';
  }
  const text = git(repo, ['show', file]);
  return versionFile === 'VERSION'
    ? parseVersion(text).join('.')
    : parseManifest(text).version;
}

// The version a pull request is raised from: the higher of the package version on the
// target branch and the highest release tag vX.Y.Z that branch holds. Both are read because
// either can be behind: a version that was never released must not be lowered by an older
// tag, and a tag must not be reused when the package file was left behind.
function baseVersion(
  repo: string,
  baseRef: string,
  versionFile: VersionFile,
): string {
  const held = heldVersion(repo, baseRef, versionFile);
  const tags = git(repo, ['tag', '--list', 'v*', '--merged', baseRef]).split(
    '\n',
  );
  return highestVersion([held, ...tags.map(tag => tag.slice(1))]);
}

/**
 * The version the branch must hold: the one that follows the version of its target. Throws
 * when that version does not belong on the target.
 */
export function wantedVersion({
  repo,
  baseRef,
  versionFile,
  scope,
}: Pick<VersionChange, 'repo' | 'baseRef' | 'versionFile' | 'scope'>): string {
  const next = nextVersion(baseVersion(repo, baseRef, versionFile), scope);
  // The name of the branch, without the name of the remote in front of it.
  assertOnLine(lineOf(baseRef.split('/').at(-1) ?? ''), next, scope);
  return next;
}

// Writes the version into its file. npm owns the format of the package files, so npm writes them.
function writeVersion(
  repo: string,
  versionFile: VersionFile,
  version: string,
): void {
  if (versionFile === 'VERSION') {
    writeFileSync(join(repo, versionFile), `${version}\n`);
    return;
  }
  const options = [
    '--no-git-tag-version',
    '--allow-same-version',
    '--ignore-scripts',
  ];
  execFileSync('npm', ['version', version, ...options], {
    cwd: repo,
    stdio: 'ignore',
  });
}

// The text of a change log in the working tree, or what it starts with when it is not there.
function changeLogText(repo: string, file: string, start: string): string {
  const path = join(repo, file);
  return existsSync(path) ? readFileSync(path, 'utf8') : start;
}

// Writes the release into both change logs, as their newest release. A change log the
// branch does not have yet is started.
function writeChangeLogs(repo: string, release: Release): void {
  for (const { file, start } of changeLogsOf(repo)) {
    const path = join(repo, file);
    mkdirSync(dirname(path), { recursive: true });
    writeFileSync(path, withRelease(changeLogText(repo, file, start), release));
  }
}

/**
 * Sets the version in both package files, writes the release into both change logs, and
 * commits them as the bot.
 */
export function setVersion({
  repo,
  baseRef,
  versionFile,
  scope,
  bot,
  entries,
  today,
}: VersionChange): VersionSet {
  const author = identity(bot);
  const version = wantedVersion({ repo, baseRef, versionFile, scope });
  const files = [
    ...WRITTEN[versionFile],
    ...changeLogsOf(repo).map(each => each.file),
  ];
  writeVersion(repo, versionFile, version);
  writeChangeLogs(repo, { version, date: today, entries });
  git(repo, ['add', ...files]);
  if (gitSucceeds(repo, ['diff', '--cached', '--quiet', '--', ...files])) {
    return { version, committed: false };
  }
  // Two -m options make the trailer its own paragraph, which is where git looks for one.
  // The trailer is how the rebuild of a branch finds this commit and leaves it out.
  git(
    repo,
    ['-c', 'commit.gpgsign=false', 'commit', '-q', '--no-verify']
      .concat(['-m', `Set version to ${version}`, '-m', 'Version-Commit: true'])
      .concat(['--', ...files]),
    author,
  );
  return { version, committed: true };
}

// Whether the commit holds the same files as HEAD, and sits on top of the target branch.
function sameAs(repo: string, commit: string, baseRef: string): boolean {
  return (
    gitSucceeds(repo, ['diff', '--quiet', commit, 'HEAD']) &&
    gitSucceeds(repo, ['merge-base', '--is-ancestor', baseRef, commit])
  );
}

/** The branch a project with number versions is worked on, by whom, and where it goes. */
type Rebase = Pick<VersionChange, 'repo' | 'baseRef' | 'bot'>;

// Such a project has one release line, so no older major version and no 1.0.0.
function assertNumbered(baseRef: string, step: Step): void {
  if (baseRef.split('/').at(-1) !== 'main') {
    throw new Error('A project whose versions are numbers releases only main.');
  }
  if (step === 'stable') {
    throw new Error('A project whose versions are numbers has no 1.0.0.');
  }
}

// Puts the checked out branch on its target, and adds no commit.
function rebaseOnly({ repo, baseRef, bot }: Rebase): string {
  const branch = git(repo, ['symbolic-ref', '--short', 'HEAD']);
  const old = git(repo, ['rev-parse', 'HEAD']);
  const rebuilt = rebuildBranch({ repo, branch, onto: baseRef, bot });
  if (rebuilt.status === 'needs hands') {
    return `needs hands: ${rebuilt.reason}`;
  }
  const kept = sameAs(repo, old, baseRef);
  git(repo, ['reset', '-q', '--hard', kept ? old : `refs/heads/${branch}`]);
  return 'version: the next number, set after the merge';
}

// Puts the checked out branch on its target without its version commits, then sets the
// version. A branch that held the same result already is left as it was, so a run that
// changes nothing pushes nothing.
function rebuildAndSet(change: VersionChange): string {
  const { repo, baseRef, bot } = change;
  const branch = git(repo, ['symbolic-ref', '--short', 'HEAD']);
  const old = git(repo, ['rev-parse', 'HEAD']);
  const rebuilt = rebuildBranch({ repo, branch, onto: baseRef, bot });
  if (rebuilt.status === 'needs hands') {
    return `needs hands: ${rebuilt.reason}`;
  }
  git(repo, ['reset', '-q', '--hard', `refs/heads/${branch}`]);
  const { version } = setVersion(change);
  if (sameAs(repo, old, baseRef)) {
    git(repo, ['reset', '-q', '--hard', old]);
    return `version: ${version} (unchanged)`;
  }
  return `version: ${version} (committed)`;
}

// The scope the command line names, or stable.
function scopeOf(text?: string): Step {
  if (text === undefined) {
    throw new Error(USAGE);
  }
  return parseStep(text);
}

// The change log entries of the pull request. Throws when its description lists none.
function entriesOf(environment: Environment): readonly string[] {
  const input = parseWith(
    changeLogEnvironmentSchema,
    // Only the two variables, read by name: the rest of the environment may hold secrets.
    {
      BODY: environment['BODY'],
      DEFAULT_ENTRY: environment['DEFAULT_ENTRY'],
    },
    'BODY or DEFAULT_ENTRY is not valid',
  );
  return readChangeLog(input.BODY, input.DEFAULT_ENTRY);
}

/** Where and when a command runs: the repository, and the moment of the call. */
export interface Call {
  readonly repo: string;
  /** Its day, in UTC, is the day of the release. */
  readonly now: Readonly<Date>;
}

/** Does what the command line asks, in the repository of the call. Returns the line to print. */
export function main(
  args: readonly string[],
  environment: Environment,
  { repo, now }: Call,
): string {
  const [first, second] = args;
  const baseRef = baseRefOf(environment);
  const { VERSION_FILE: versionFile } = parseWith(
    versionFileSchema,
    { VERSION_FILE: environment['VERSION_FILE'] },
    'VERSION_FILE is not valid',
  );
  if (first === '--preview') {
    const scope = scopeOf(second);
    entriesOf(environment);
    if (versionFile === 'number') {
      assertNumbered(baseRef, scope);
      return 'version: the next number, set after the merge';
    }
    return `version: ${wantedVersion({ repo, baseRef, versionFile, scope })}`;
  }
  const scope = scopeOf(first);
  const bot = botOf(environment);
  const entries = entriesOf(environment);
  if (versionFile === 'number') {
    assertNumbered(baseRef, scope);
    return rebaseOnly({ repo, baseRef, bot });
  }
  const today = now.toISOString().slice(0, 10);
  return rebuildAndSet({
    repo,
    baseRef,
    versionFile,
    scope,
    bot,
    entries,
    today,
  });
}

if (import.meta.main) {
  try {
    const call = { repo: process.cwd(), now: new Date() };
    // Only these variables, read by name: the rest of the environment may hold secrets.
    const environment = {
      BASE_REF: process.env['BASE_REF'],
      BODY: process.env['BODY'],
      BOT_EMAIL: process.env['BOT_EMAIL'],
      BOT_NAME: process.env['BOT_NAME'],
      DEFAULT_ENTRY: process.env['DEFAULT_ENTRY'],
      VERSION_FILE: process.env['VERSION_FILE'],
    };
    console.log(main(process.argv.slice(2), environment, call));
  } catch (caught) {
    if (!(caught instanceof Error)) {
      throw caught;
    }
    console.error(`set-version: ${caught.message}`);
    process.exitCode = 1;
  }
}
