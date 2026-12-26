// The rules that turn a pull request description into the next version. Nothing here reads
// a file, git or the network, so every rule is tested without them.

import { z } from 'zod';
import { parseWith } from './parse.mts';

const scopeSchema = z.enum(['revision', 'minor', 'major']);

/** How much a change changes for a user of the package. It decides the next version. */
export type Scope = z.infer<typeof scopeSchema>;

// The first stable version, 1.0.0. An admin asks for it by hand. A description cannot.
const STABLE = 'stable';

/** What decides the next version: the scope of the change, or the first stable version. */
export type Step = Scope | typeof STABLE;

// One part of a version: a whole number, without a zero in front of it.
const partSchema = z
  .string()
  .regex(/^(?:0|[1-9]\d*)$/u)
  .pipe(z.coerce.number<string>())
  .pipe(z.int());

// Three whole numbers of at most 16 digits, and two dots.
const MAX_VERSION_LENGTH = 50;

// A version X.Y.Z, as its three numbers.
const versionSchema = z
  .string()
  .max(MAX_VERSION_LENGTH)
  .transform(text => text.split('.'))
  .pipe(z.tuple([partSchema, partSchema, partSchema]))
  .readonly();

type Version = z.infer<typeof versionSchema>;

// Generous: no package name, version or version range comes near it.
const MAX_TEXT_LENGTH = 1000;

const textSchema = z.string().max(MAX_TEXT_LENGTH);

// The part of a package.json that these rules read. npm owns the format of the file, and
// the file holds much more, which passes.
const manifestSchema = z
  .object({
    version: textSchema,
  })
  .readonly();

/** The part of a package.json that these rules read. */
export type Manifest = z.infer<typeof manifestSchema>;

const FIELD = /^change_scope:(.*)$/iu;
const FENCE = /^\s*```/u;
const COMMENT = /<!--[\s\S]*?(?:-->|$)/gu;

/** The scope a text names. Throws when it names none. */
export function parseScope(text: string): Scope {
  const scope = scopeSchema.safeParse(text);
  if (!scope.success) {
    throw new Error(`scope "${text}" is not revision, minor or major`);
  }
  return scope.data;
}

/** The step a text names: a scope, or stable. Throws when it names none. */
export function parseStep(text: string): Step {
  return text === STABLE ? STABLE : parseScope(text);
}

/** The content of a package.json, from its text. Throws when it does not fit. */
export function parseManifest(text: string): Manifest {
  return parseWith(
    manifestSchema,
    JSON.parse(text),
    'package.json is not valid',
  );
}

// Comments and fenced code blocks are dropped, so the template can explain the field, or
// show an example of it, without that text counting as the author's choice.
function visibleLines(body: string): readonly string[] {
  const lines = body.replaceAll('\r', '').replaceAll(COMMENT, '').split('\n');
  const visible: string[] = [];
  let inFence = false;
  for (const line of lines) {
    if (FENCE.test(line)) {
      inFence = !inFence;
    } else if (!inFence) {
      visible.push(line);
    }
  }
  return visible;
}

// The scope of a description that does not have the field.
function scopeWithoutField(defaultScope?: string): Scope {
  const scope = scopeSchema.safeParse(defaultScope);
  if (!scope.success) {
    throw new Error(
      'change_scope: missing. Add one line to the description: ' +
        '"change_scope: revision", "change_scope: minor" or "change_scope: major".',
    );
  }
  return scope.data;
}

/**
 * The scope a pull request description declares. `defaultScope` is for authors that cannot
 * fill in the field, such as a dependency bot; it counts only when the field is missing.
 */
export function readChangeScope(body: string, defaultScope?: string): Scope {
  const values = visibleLines(body).flatMap(line => {
    const value = FIELD.exec(line)?.[1];
    return value === undefined ? [] : [value.trim()];
  });
  const [value, ...more] = values;
  if (value === undefined) {
    return scopeWithoutField(defaultScope);
  }
  if (more.length > 0) {
    throw new Error(
      `change_scope: given ${String(values.length)} times. Give it once.`,
    );
  }
  const scope = scopeSchema.safeParse(value);
  if (!scope.success) {
    throw new Error(
      `change_scope: "${value}" is not valid. Use revision, minor or major.`,
    );
  }
  return scope.data;
}

const LOG_HEADING = /^##\s+change log\s*$/iu;
const HEADING = /^#{1,2}\s/u;
// A list item, and its text. An item with no text is one too.
const ITEM = /^[-*](?:\s+|$)(.*)$/u;
const NO_LOG =
  'Change log: missing. Add a section "## Change log" to the description, with one list ' +
  'item for each thing a user would notice, or one item that starts with "Internal:".';
const NOT_AN_ITEM =
  'Change log: every entry is a list item. Start each one with "- ".';

// The lines of the section "## Change log": from its heading to the next heading.
function changeLogLines(body: string): readonly string[] | undefined {
  const lines = visibleLines(body);
  const start = lines.findIndex(line => LOG_HEADING.test(line));
  if (start === -1) {
    return undefined;
  }
  const rest = lines.slice(start + 1);
  const end = rest.findIndex(line => HEADING.test(line));
  return end === -1 ? rest : rest.slice(0, end);
}

// The entries of the lines of a list. A line that is not an item goes on with the item
// before it, so an entry may be written over several lines.
function entriesOf(lines: readonly string[]): readonly string[] {
  let entries: readonly string[] = [];
  for (const line of lines.map(each => each.trim()).filter(Boolean)) {
    const item = ITEM.exec(line)?.[1];
    const last = entries.at(-1);
    if (item !== undefined) {
      entries = [...entries, item];
    } else if (last === undefined) {
      throw new Error(NOT_AN_ITEM);
    } else {
      entries = [...entries.slice(0, -1), `${last} ${line}`];
    }
  }
  return entries.filter(entry => entry !== '');
}

/**
 * The entries a pull request description lists under "## Change log": what a user of the
 * package would notice, one list item each. `defaultEntry` is for authors that cannot write
 * the section, such as a dependency bot; it counts only when the section is missing.
 */
export function readChangeLog(
  body: string,
  defaultEntry = '',
): readonly string[] {
  const lines = changeLogLines(body);
  const fallback = defaultEntry.trim();
  if (lines === undefined && fallback !== '') {
    return [fallback];
  }
  const entries = entriesOf(lines ?? []);
  if (entries.length === 0) {
    throw new Error(NO_LOG);
  }
  return entries;
}

/** What a release brings: its version, the day it was set, and its change log entries. */
export interface Release {
  readonly version: string;
  /** yyyy-mm-dd */
  readonly date: string;
  readonly entries: readonly string[];
}

// The heading of a release in a change log, with its version and its day.
const RELEASE = /^## (\S+) - (\d{4}-\d{2}-\d{2})\s*$/u;

/** A release as a change log shows it: its heading, then its entries as a list. */
export function releaseSection({ version, date, entries }: Release): string {
  return [
    `## ${version} - ${date}`,
    '',
    ...entries.map(each => `- ${each}`),
  ].join('\n');
}

/**
 * A change log with `release` as its newest release: under what the text holds before its
 * first release, and above the releases it has. A text whose newest release has the same
 * version gets that release replaced, so writing a release twice changes nothing.
 */
export function withRelease(text: string, release: Release): string {
  const lines = text.split('\n');
  const starts = lines.flatMap((line, index) =>
    RELEASE.test(line) ? [index] : [],
  );
  const [first = lines.length, second = lines.length] = starts;
  const same = RELEASE.exec(lines[first] ?? '')?.[1] === release.version;
  const parts = [
    lines.slice(0, first).join('\n').trim(),
    releaseSection(release),
    lines
      .slice(same ? second : first)
      .join('\n')
      .trim(),
  ];
  return `${parts.filter(part => part !== '').join('\n\n')}\n`;
}

/**
 * The entries a change log lists for a version, as the list it holds. Throws when it has none,
 * because every release is written there before its merge.
 */
export function releaseNotes(text: string, version: string): string {
  const lines = text.split('\n');
  const start = lines.findIndex(line => RELEASE.exec(line)?.[1] === version);
  const rest = start === -1 ? [] : lines.slice(start + 1);
  const end = rest.findIndex(line => RELEASE.test(line));
  const notes = (end === -1 ? rest : rest.slice(0, end)).join('\n').trim();
  if (notes === '') {
    throw new Error(`The change log has no entries for ${version}.`);
  }
  return notes;
}

/** Whether a version on npm is a release, X.Y.Z. A reserved name has one like 0.0.0-stage. */
export function isRelease(text: string): boolean {
  return versionSchema.safeParse(text).success;
}

/** The three numbers of a version X.Y.Z. Throws for any other text. */
export function parseVersion(text: string): Version {
  const parsed = versionSchema.safeParse(text);
  if (!parsed.success) {
    throw new Error(`version "${text}" is not X.Y.Z`);
  }
  return parsed.data;
}

/**
 * The version that follows `current` for a change of the given scope. In version 0, a change
 * that can break existing code raises the second part, and any other change the third, as npm's
 * caret ranges read them. No scope leaves version 0: that is a decision of the maintainer, who
 * asks for the step `stable`.
 */
export function nextVersion(current: string, step: Step): string {
  const [major, minor, revision] = parseVersion(current);
  if (step === STABLE) {
    if (major !== 0) {
      throw new Error(
        `1.0.0 cannot follow ${current}: the project left version 0 already`,
      );
    }
    return '1.0.0';
  }
  const next: Readonly<Record<Scope, Version>> =
    major === 0
      ? {
          revision: [0, minor, revision + 1],
          minor: [0, minor, revision + 1],
          major: [0, minor + 1, 0],
        }
      : {
          revision: [major, minor, revision + 1],
          minor: [major, minor + 1, 0],
          major: [major + 1, 0, 0],
        };
  return next[step].join('.');
}

/** Below zero when `a` is the lower version, above zero when it is the higher one. */
export function compare(a: Version, b: Version): number {
  if (a[0] !== b[0]) {
    return a[0] - b[0];
  }
  if (a[1] !== b[1]) {
    return a[1] - b[1];
  }
  return a[2] - b[2];
}

/**
 * The highest X.Y.Z in the list. Anything else in the list is skipped, so a tag with a
 * suffix such as -rc.1 never counts as a release.
 */
export function highestVersion(versions: readonly string[]): string {
  const sorted = versions
    .flatMap(version => {
      const parsed = versionSchema.safeParse(version);
      return parsed.success ? [parsed.data] : [];
    })
    .toSorted(compare);
  const highest = sorted.at(-1);
  return highest === undefined ? '0.0.0' : highest.join('.');
}

/**
 * The version just below `version` among the tagged versions, when it is not on npm yet.
 * Releases are published in the order of their versions, so this one has to wait for it.
 * Undefined when there is no version below, or it is published.
 */
export function unpublishedPredecessor(
  version: string,
  tagged: readonly string[],
  published: readonly string[],
): string | undefined {
  const current = versionSchema.parse(version);
  const below = highestVersion(
    tagged.filter(tag => {
      const parsed = versionSchema.safeParse(tag);
      return parsed.success && compare(parsed.data, current) < 0;
    }),
  );
  return below === '0.0.0' || published.includes(below) ? undefined : below;
}
