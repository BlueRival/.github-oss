// The settings file of a project, .github/pipeline.json, and what the workflow does with it.
// The schema is strict: a name that is not known is an error, so a typing mistake never
// turns a check off without a word.

import { z } from 'zod';
import { parseWith, type Unchecked } from './parse.mts';

const MAX_TEXT = 2000;
const MAX_LIST = 64;

const textSchema = z.string().min(1).max(MAX_TEXT);
const commandSchema = textSchema.regex(/\S/u);

// Each system, the machine of GitHub that runs it, and its name in the list of checks.
// FreeBSD has no machine of its own: it runs in a virtual machine on Linux.
const RUNNERS = {
  linux: { runner: 'ubuntu-latest', label: '' },
  'linux-arm64': { runner: 'ubuntu-24.04-arm', label: 'Linux arm64' },
  'macos-arm64': { runner: 'macos-latest', label: 'macOS arm64' },
} as const;

const FREEBSD = /^freebsd-(?<release>\d{2}\.\d)$/u;

const systemSchema = z.union([
  z.enum(['linux', 'linux-arm64', 'macos-arm64']),
  z.templateLiteral(['freebsd-', z.string().regex(/^\d{2}\.\d$/u)]),
]);

// A place to run a command: a system, a version of Node.js, and a command of its own when
// the common one does not fit there.
const placeSchema = z.strictObject({
  system: systemSchema.default('linux'),
  node: textSchema.regex(/^\d+(?:\.\d+\.\d+)?$/u).exactOptional(),
  run: commandSchema.exactOptional(),
});

const placesSchema = z.array(placeSchema).min(1).max(MAX_LIST);

// A folder below a top folder, such as site/pages/*/library/. A star stands for one whole part.
// The first and the last part are names, so no entry covers the repository or a top folder.
const FOLDER =
  /^(?:[\w-][\w.-]*\/)(?:(?:[\w-][\w.-]*|\*)\/)*(?:[\w-][\w.-]*\/)$/u;

const repositorySchema = textSchema.regex(/^[\w.-]+$/u);

// GitHub takes the name of a message (event_type) of at most 100 characters.
const messageSchema = z.string().regex(/^[\w.-]{1,100}$/u);

const toldSchema = z.union([
  repositorySchema.transform(repository => ({
    repository,
    message: 'deploy',
  })),
  z.strictObject({
    repository: repositorySchema,
    message: messageSchema,
  }),
]);

// A file in the pages of the build: no part of its path is hidden or leads up.
const pageSchema = textSchema.regex(/^(?:[\w-][\w.-]*\/)*[\w-][\w.-]*$/u);

const packagesSchema = z.strictObject({
  /** The name that apt shows for the repositories. */
  name: textSchema.regex(/^[\w. -]+$/u),
  /** The public keys that people install, as files in the pages. */
  openpgp: pageSchema,
  /** Every Alpine signature names its key by this file name. */
  alpine: pageSchema.regex(/\.rsa\.pub$/u),
  /** The pages that get a signed copy next to them, such as a setup script. */
  sign: z.array(pageSchema).max(MAX_LIST).default([]),
  /** Where a release goes, over SSH: <user>@<machine>:<port>. */
  to: textSchema
    .regex(/^[a-z][\w-]*@[a-z\d][a-z\d.-]*:\d{1,5}$/u)
    .exactOptional(),
});

const settingsSchema = z.strictObject({
  /** The file that holds the version, or number: 1, 2, 3, which is in no file, only in tags. */
  version: z.enum(['package.json', 'VERSION', 'number']),
  /** Messages (repository_dispatch) that release the tip of main again. Only for numbers. */
  releaseOn: z.array(messageSchema).max(MAX_LIST).default([]),
  /** Gets the checkout ready: installs the locked packages. */
  setup: commandSchema.exactOptional(),
  /** Checks of the code itself. Each runs once, on Linux, in order. */
  check: z.array(commandSchema).min(1).max(MAX_LIST),
  test: z.strictObject({ run: commandSchema, on: placesSchema }),
  /** The coverage report that the test command writes, for Codecov. */
  coverage: textSchema.exactOptional(),
  /** Builds what is published, once. */
  build: z
    .strictObject({ run: commandSchema, files: textSchema })
    .exactOptional(),
  /** Runs of the built files, as a user gets them. */
  real: z
    .array(
      z.strictObject({
        name: textSchema,
        run: commandSchema,
        on: placesSchema,
      }),
    )
    .max(MAX_LIST)
    .default([]),
  /**
   * The build makes packages for operating systems, and signed repositories are made of them. The
   * runs in "real" get test repositories (docs/design.md, "A repository of OS packages").
   */
  packages: packagesSchema.exactOptional(),
  publish: z
    .array(z.enum(['npm', 'packages', 'github-release']))
    .max(MAX_LIST)
    .default([]),
  /**
   * The release holds SHA256SUMS of its files, and its OpenPGP signature. This is the fingerprint
   * of the primary key. The key is the secret SIGNING_OPENPGP_SUBKEY of the environment "publish".
   */
  checksums: z
    .strictObject({ openpgp: textSchema.regex(/^[0-9A-F]{40}$/u) })
    .exactOptional(),
  /** The languages CodeQL reads. The workflow files are always read. */
  codeql: z
    .array(z.enum(['javascript-typescript', 'go', 'python']))
    .default([]),
  /**
   * Folders of generated files that CodeQL leaves out, each with the reason. The list of the
   * target branch counts, so a pull request cannot hide its own code. Go is built for its scan,
   * and is always scanned whole.
   */
  unscanned: z
    .array(
      z.strictObject({
        folder: textSchema.regex(FOLDER),
        reason: commandSchema,
      }),
    )
    .max(MAX_LIST)
    .default([]),
  /** Checks of other companies that a merge waits for. */
  outside: z.array(z.enum(['sonarcloud', 'socket'])).default([]),
  /** How long the checks may take. Longer gives a warning, never a failure. */
  testTimeMinutes: z.int().min(1).max(600).exactOptional(),
  /** How long a release may take, from the merge to npm. Longer gives a warning. */
  releaseTimeMinutes: z.int().min(1).max(600).exactOptional(),
  /** Commands of the scheduled run. Files they change become a pull request. */
  nightly: z.array(commandSchema).max(MAX_LIST).default([]),
  /**
   * Branches of updates that a scheduled job makes from code that an admin approved. The queue
   * takes their pull requests without a new approval when the release bot opened, pushed and
   * labeled them (admission-rules.mts).
   */
  approvedUpdates: z
    .array(textSchema.regex(/^[\w.-]+$/u))
    .max(MAX_LIST)
    .default([]),
  /** Repositories of the same organization that get a message after a release. */
  tell: z.array(toldSchema).max(MAX_LIST).default([]),
});

export type Settings = z.output<typeof settingsSchema>;
type Place = z.output<typeof placeSchema>;

/** One job of a matrix. */
export interface Cell {
  readonly name: string;
  readonly runner: string;
  /** The FreeBSD release, or empty on every other system. */
  readonly freebsd: string;
  /** The version of Node.js, or empty for the one .nvmrc names. */
  readonly node: string;
  readonly run: string;
}

/** The settings, from the text of the file. Throws and names every field that is wrong. */
export function parseSettings(input: Unchecked): Settings {
  const settings = parseWith(
    settingsSchema,
    input,
    '.github/pipeline.json is not valid',
  );
  if (settings.build === undefined && settings.real.length > 0) {
    throw new Error(
      '.github/pipeline.json is not valid:\n  real: needs "build", which makes the files it runs',
    );
  }
  if (settings.version === 'number' && settings.publish.includes('npm')) {
    throw new Error(
      '.github/pipeline.json is not valid:\n  version: npm takes no number, only a version such as 1.2.3',
    );
  }
  if (settings.version !== 'number' && settings.releaseOn.length > 0) {
    throw new Error(
      '.github/pipeline.json is not valid:\n  releaseOn: needs "version": "number", because any other version needs a merge',
    );
  }
  if (settings.build === undefined && settings.publish.includes('npm')) {
    throw new Error(
      '.github/pipeline.json is not valid:\n  publish: npm needs "build", which makes the package',
    );
  }
  if (
    settings.packages !== undefined &&
    (settings.build === undefined || settings.real.length === 0)
  ) {
    throw new Error(
      '.github/pipeline.json is not valid:\n  packages: needs "build", which makes them, and "real", which installs them from test repositories',
    );
  }
  if (
    settings.publish.includes('packages') &&
    settings.packages?.to === undefined
  ) {
    throw new Error(
      '.github/pipeline.json is not valid:\n  publish: packages needs "packages" with "to", which says where they go',
    );
  }
  if (settings.packages !== undefined && settings.checksums !== undefined) {
    throw new Error(
      '.github/pipeline.json is not valid:\n  checksums: a project with "packages" has signed repositories in place of files on its release',
    );
  }
  if (settings.packages !== undefined && settings.publish.includes('npm')) {
    throw new Error(
      '.github/pipeline.json is not valid:\n  packages: a project publishes to npm or has package repositories, not both',
    );
  }
  if (
    settings.checksums !== undefined &&
    (settings.build === undefined ||
      !settings.publish.includes('github-release'))
  ) {
    throw new Error(
      '.github/pipeline.json is not valid:\n  checksums: needs "build", which makes the files, and github-release in "publish", which holds them',
    );
  }
  if (
    settings.releaseTimeMinutes !== undefined &&
    !settings.publish.includes('npm')
  ) {
    throw new Error(
      '.github/pipeline.json is not valid:\n  releaseTimeMinutes: needs npm in "publish", which gives the time of the release',
    );
  }
  return settings;
}

const isMac = ({ system }: Place): boolean => system.startsWith('macos-');

function cellOf(title: string, common: string, place: Place): Cell {
  const freebsd = FREEBSD.exec(place.system)?.groups?.['release'] ?? '';
  const known = Object.entries(RUNNERS).find(([name]) => name === place.system);
  const machine = known?.[1] ?? {
    runner: RUNNERS.linux.runner,
    label: `FreeBSD ${freebsd}`,
  };
  const node = place.node ?? '';
  const where = [machine.label, node === '' ? '' : `Node ${node}`]
    .filter(part => part !== '')
    .join(', ');
  return {
    name: where === '' ? title : `${title} (${where})`,
    runner: machine.runner,
    freebsd,
    node,
    run: place.run ?? common,
  };
}

/** The jobs of the tests and of the real runs. */
export interface Plan {
  readonly test: readonly Cell[];
  readonly real: readonly Cell[];
}

/**
 * The jobs a pull request runs. A partial run leaves macOS out, because GitHub has few of those
 * machines. A draft and a push by Dependabot get one. Neither can be merged as it is: marking a
 * draft ready runs everything, and so does the version commit that the queue pushes.
 */
export function planOf(settings: Settings, partial: boolean): Plan {
  const wanted = (places: readonly Place[]): readonly Place[] =>
    partial ? places.filter(place => !isMac(place)) : places;
  const plan = {
    test: wanted(settings.test.on).map(place =>
      cellOf('Test', settings.test.run, place),
    ),
    real: settings.real.flatMap(({ name, run, on }) =>
      wanted(on).map(place => cellOf(name, run, place)),
    ),
  };
  const names = [...plan.test, ...plan.real].map(cell => cell.name);
  const twice = names.find((name, index) => names.indexOf(name) !== index);
  if (twice !== undefined) {
    throw new Error(
      `.github/pipeline.json is not valid:\n  "${twice}" is listed twice. Give each run its own name or place.`,
    );
  }
  return plan;
}
