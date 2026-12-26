// In which order the files of package repositories are sent, so that a reader never sees an index
// that names a missing file. No input or output here.

/** What a file is to a reader: found by its fixed name, found through an entry, or a package. */
type Part = 'entry' | 'index' | 'content';

/** The checksum of each file, by its path in the repositories. */
export type Files = ReadonlyMap<string, string>;

// The files that a package manager asks for by a fixed name.
const ENTRIES: readonly RegExp[] = [
  /(?:^|\/)dists\/(?!.*\/by-hash\/)/u,
  /(?:^|\/)repodata\/repomd\.xml(?:\.\w+)?$/u,
  /(?:^|\/)APKINDEX\.tar\.gz$/u,
  /(?:^|\/)freebsd\/[^/]+\/(?:meta|meta\.conf|(?:packagesite|data|filesite)\.\w+)$/u,
];

// The files that an entry names by their checksum, so a new one never replaces an old one.
const INDEXES: readonly RegExp[] = [/\/by-hash\//u, /(?:^|\/)repodata\//u];

export function partOf(path: string): Part {
  if (ENTRIES.some(pattern => pattern.test(path))) {
    return 'entry';
  }
  return INDEXES.some(pattern => pattern.test(path)) ? 'index' : 'content';
}

export interface UploadPlan {
  /** New files that nothing names yet: the packages. */
  readonly packages: readonly string[];
  /** New index files, which name the packages. */
  readonly indexes: readonly string[];
  /** Everything after the upload. What is there and not in this list is deleted at the end. */
  readonly all: readonly string[];
  /** Index files of the release before, for a reader who has its entry file already. */
  readonly kept: readonly string[];
}

/**
 * The plan of an upload. `named` is the text of the published entry files. `pages` are the files
 * that may change: they belong to no repository, such as the page that explains how to install.
 * Throws when a published package is missing or has other content, because people installed it.
 */
export function uploadPlan(
  published: Files,
  release: Files,
  named: string,
  pages: ReadonlySet<string>,
): UploadPlan {
  const contents = [...published.keys()].filter(
    path => partOf(path) === 'content' && !pages.has(path),
  );
  const gone = contents.filter(path => !release.has(path));
  const changed = contents.filter(
    path => release.has(path) && release.get(path) !== published.get(path),
  );
  if (gone.length > 0 || changed.length > 0) {
    throw new Error(
      [
        'Nothing was sent. A published package is never deleted or changed.',
        ...gone.map(path => `  deleted: ${path}`),
        ...changed.map(path => `  changed: ${path}`),
      ].join('\n'),
    );
  }
  const added = [...release.keys()].filter(path => !published.has(path));
  const kept = [...published.keys()].filter(
    path =>
      partOf(path) === 'index' &&
      !release.has(path) &&
      named.includes(path.slice(path.lastIndexOf('/') + 1)),
  );
  return {
    packages: added.filter(
      path => partOf(path) === 'content' && !pages.has(path),
    ),
    indexes: added.filter(path => partOf(path) === 'index'),
    all: [...release.keys()],
    kept,
  };
}
