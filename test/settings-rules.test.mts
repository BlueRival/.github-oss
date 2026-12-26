import { describe, expect, it } from 'vitest';
import { parseSettings, planOf } from '../scripts/settings-rules.mts';

const SMALLEST = {
  version: 'package.json',
  check: ['npm run lint'],
  test: { run: 'npm test', on: [{}] },
};

const BUILD = { run: 'npm pack', files: 'thing-*.tgz' };

describe('parseSettings', () => {
  it('fills in what a small project leaves out', () => {
    expect(parseSettings(SMALLEST)).toStrictEqual({
      ...SMALLEST,
      test: { run: 'npm test', on: [{ system: 'linux' }] },
      real: [],
      publish: [],
      codeql: [],
      outside: [],
      nightly: [],
      tell: [],
      releaseOn: [],
      approvedUpdates: [],
      unscanned: [],
    });
  });

  it.each([
    ['a name that is not known', { ...SMALLEST, tests: {} }, 'tests'],
    ['an empty command', { ...SMALLEST, check: [' '] }, 'check.0'],
    ['no checks', { ...SMALLEST, check: [] }, 'check'],
    [
      'an unknown system',
      { ...SMALLEST, test: { run: 'x', on: [{ system: 'beos' }] } },
      'test.on.0.system',
    ],
    [
      'an Intel Mac',
      { ...SMALLEST, test: { run: 'x', on: [{ system: 'macos-x64' }] } },
      'test.on.0.system',
    ],
    [
      'an unknown version file',
      { ...SMALLEST, version: 'version.txt' },
      'version',
    ],
    [
      'npm without a build',
      { ...SMALLEST, publish: ['npm'] },
      'publish: npm needs "build"',
    ],
    [
      'a real run without a build',
      { ...SMALLEST, real: [{ name: 'Real run', run: 'x', on: [{}] }] },
      'real: needs "build"',
    ],
    [
      'a release time limit without npm',
      { ...SMALLEST, releaseTimeMinutes: 6 },
      'releaseTimeMinutes: needs npm',
    ],
    [
      'a repository with a path',
      { ...SMALLEST, tell: ['other/website'] },
      'tell.0',
    ],
  ])('refuses %s, and names the field', (_, settings, field) => {
    expect(() => parseSettings(settings)).toThrow(field);
  });
});

describe('parseSettings, on what a release signs and sends', () => {
  const FINGERPRINT = '0123456789ABCDEF0123456789ABCDEF01234567';
  const RELEASED = {
    ...SMALLEST,
    build: { run: 'make archives', files: 'dist/*.tar.gz' },
    publish: ['github-release'],
  };

  it('reads the key that signs the checksums', () => {
    expect(
      parseSettings({ ...RELEASED, checksums: { openpgp: FINGERPRINT } })
        .checksums,
    ).toEqual({ openpgp: FINGERPRINT });
  });

  it.each([
    ['a short key id', { ...RELEASED, checksums: { openpgp: 'ABCDEF01' } }],
    ['no key', { ...RELEASED, checksums: {} }],
    [
      'checksums without files',
      { ...SMALLEST, checksums: { openpgp: FINGERPRINT } },
    ],
    [
      'checksums without a GitHub release to put them on',
      { ...RELEASED, publish: [], checksums: { openpgp: FINGERPRINT } },
    ],
  ])('refuses %s', (_, settings) => {
    expect(() => parseSettings(settings)).toThrow('checksums');
  });

  it('sends "deploy", or the message that the settings name', () => {
    expect(
      parseSettings({
        ...SMALLEST,
        tell: [
          'website',
          { repository: 'packages', message: 'program-released' },
        ],
      }).tell,
    ).toEqual([
      { repository: 'website', message: 'deploy' },
      { repository: 'packages', message: 'program-released' },
    ]);
  });

  it.each(['', 'two words', 'a'.repeat(101)])(
    'refuses the message "%s"',
    message => {
      expect(() =>
        parseSettings({ ...SMALLEST, tell: [{ repository: 'site', message }] }),
      ).toThrow('tell.0');
    },
  );
});

describe('parseSettings, on versions that are numbers', () => {
  const NUMBERED = { ...SMALLEST, version: 'number' };

  it('reads the messages that release again', () => {
    expect(
      parseSettings({ ...NUMBERED, releaseOn: ['program-released'] }).releaseOn,
    ).toEqual(['program-released']);
  });

  it.each([
    ['npm', { ...NUMBERED, publish: ['npm'] }, 'npm takes no number'],
    [
      'releaseOn with a version from a file',
      { ...SMALLEST, releaseOn: ['program-released'] },
      'releaseOn: needs',
    ],
  ])('refuses %s', (_, settings, message) => {
    expect(() => parseSettings(settings)).toThrow(message);
  });
});

describe('parseSettings, on folders that CodeQL leaves out', () => {
  const REASON = 'Built by another program.';
  const parse = (folder: string, reason = REASON) =>
    parseSettings({ ...SMALLEST, unscanned: [{ folder, reason }] }).unscanned;

  it.each(['site/pages/*/public/library/', 'site/demo/', 'docs/v1.2/api/'])(
    'takes %s',
    folder => {
      expect(parse(folder)).toStrictEqual([{ folder, reason: REASON }]);
    },
  );

  it.each([
    ['the whole repository', '/'],
    ['the whole repository, as a pattern', '*/'],
    ['any depth', 'site/**/library/'],
    ['a top folder', 'src/'],
    ['every folder of a top folder', 'src/*/'],
    ['a folder below any top folder', '*/library/'],
    ['the workflows', '.github/workflows/'],
    ['a way out of the repository', 'site/../src/'],
    ['the folder itself', 'site/./'],
    ['a path from the root', '/site/demo/'],
    ['part of a name', 'site/lib*/'],
    ['a file', 'site/demo.js'],
  ])('refuses %s', (_, folder) => {
    expect(() => parse(folder)).toThrow('unscanned.0.folder');
  });

  it('refuses an entry without a reason in words', () => {
    expect(() => parse('site/demo/', ' ')).toThrow('unscanned.0.reason');
    expect(() =>
      parseSettings({ ...SMALLEST, unscanned: [{ folder: 'site/demo/' }] }),
    ).toThrow('unscanned.0.reason');
  });
});

describe('planOf', () => {
  const settings = parseSettings({
    ...SMALLEST,
    test: {
      run: 'npm test',
      on: [
        { node: '26' },
        { system: 'macos-arm64', node: '26' },
        { system: 'freebsd-15.1', node: '26', run: 'npm run test:bsd' },
      ],
    },
    build: BUILD,
    real: [
      {
        name: 'Real run',
        run: 'sh run.sh',
        on: [{ system: 'linux-arm64' }, {}],
      },
    ],
  });

  it('gives each place its machine, its name and its command', () => {
    expect(planOf(settings, false)).toStrictEqual({
      test: [
        {
          name: 'Test (Node 26)',
          runner: 'ubuntu-latest',
          freebsd: '',
          node: '26',
          run: 'npm test',
        },
        {
          name: 'Test (macOS arm64, Node 26)',
          runner: 'macos-latest',
          freebsd: '',
          node: '26',
          run: 'npm test',
        },
        {
          name: 'Test (FreeBSD 15.1, Node 26)',
          runner: 'ubuntu-latest',
          freebsd: '15.1',
          node: '26',
          run: 'npm run test:bsd',
        },
      ],
      real: [
        {
          name: 'Real run (Linux arm64)',
          runner: 'ubuntu-24.04-arm',
          freebsd: '',
          node: '',
          run: 'sh run.sh',
        },
        {
          name: 'Real run',
          runner: 'ubuntu-latest',
          freebsd: '',
          node: '',
          run: 'sh run.sh',
        },
      ],
    });
  });

  it('leaves macOS out of a draft', () => {
    const names = planOf(settings, true).test.map(cell => cell.name);
    expect(names).toStrictEqual([
      'Test (Node 26)',
      'Test (FreeBSD 15.1, Node 26)',
    ]);
  });

  it('refuses the same place twice', () => {
    const twice = parseSettings({
      ...SMALLEST,
      test: { run: 'x', on: [{}, {}] },
    });
    expect(() => planOf(twice, false)).toThrow('"Test" is listed twice');
  });
});

describe('parseSettings, on package repositories', () => {
  const PACKAGES = {
    name: 'Sample',
    openpgp: 'keys/sample.asc',
    alpine: 'keys/sample.rsa.pub',
  };
  const PROJECT = {
    ...SMALLEST,
    version: 'number',
    build: { run: 'make packages', files: 'dist/packages' },
    real: [{ name: 'Install', run: 'make install-test', on: [{}] }],
    packages: PACKAGES,
  };

  it('reads them, and signs no page unless the settings name it', () => {
    expect(parseSettings(PROJECT).packages).toStrictEqual({
      ...PACKAGES,
      sign: [],
    });
  });

  it.each([
    ['without a build', { ...PROJECT, build: undefined, real: [] }, 'build'],
    ['without a run that installs them', { ...PROJECT, real: [] }, 'real'],
    [
      'next to npm',
      { ...PROJECT, version: 'package.json', publish: ['npm'] },
      'not both',
    ],
    [
      'next to signed checksums',
      {
        ...PROJECT,
        checksums: { openpgp: 'A'.repeat(40) },
        publish: ['github-release'],
      },
      'checksums',
    ],
    ['published to nowhere', { ...PROJECT, publish: ['packages'] }, '"to"'],
    [
      'with an address that ssh would read as an option',
      { ...PROJECT, packages: { ...PACKAGES, to: '-oProxyCommand=x@y:22' } },
      'packages.to',
    ],
    [
      'with a key outside the pages',
      { ...PROJECT, packages: { ...PACKAGES, openpgp: '../sample.asc' } },
      'packages.openpgp',
    ],
    [
      'with an Alpine key that apk would not find',
      { ...PROJECT, packages: { ...PACKAGES, alpine: 'keys/sample.pem' } },
      'packages.alpine',
    ],
  ])('refuses packages %s', (_, settings, reason) => {
    const { build, ...rest } = settings;
    expect(() =>
      parseSettings(build === undefined ? rest : { ...rest, build }),
    ).toThrow(reason);
  });
});
