import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, it } from 'vitest';
import { git, gitSucceeds } from '../scripts/git.mts';
import { parseManifest } from '../scripts/release-rules.mts';
import { main, setVersion, wantedVersion } from '../scripts/set-version.mts';
import { BOT, commitAll, makeRepo, removeRepo, write } from './repo.mts';

const CHANGE_LOG = 'CHANGELOG.md';
const HISTORY = 'site/pages/overview/history.md';

// The change log entries and the day that every call of setVersion here gets.
const RELEASE = {
  versionFile: 'package.json',
  entries: ['Fixed: a.'],
  today: '2026-01-02',
} as const;

// The version a package file holds. The lock file names it the same way.
function versionIn(repo: string, file: string): string {
  return parseManifest(readFileSync(join(repo, file), 'utf8')).version;
}

describe('setVersion', () => {
  let repo = '';

  beforeEach(() => {
    repo = makeRepo('1.2.3');
    git(repo, ['checkout', '-q', '-b', 'change']);
    write(repo, 'a.txt', 'a\n');
    commitAll(repo, 'Add a');
  });

  afterEach(() => {
    removeRepo(repo);
  });

  it('commits the next version as the bot, in both package files', () => {
    const result = setVersion({
      repo,
      baseRef: 'main',
      scope: 'minor',
      bot: BOT,
      ...RELEASE,
    });

    assert.deepEqual(result, { version: '1.3.0', committed: true });
    assert.equal(versionIn(repo, 'package.json'), '1.3.0');
    assert.equal(versionIn(repo, 'package-lock.json'), '1.3.0');
    assert.equal(
      git(repo, [
        'log',
        '-1',
        '--format=%an <%ae>|%s|%(trailers:key=Version-Commit)',
      ]),
      'release[bot] <release[bot]@example.com>|Set version to 1.3.0|Version-Commit: true',
    );
    assert.equal(git(repo, ['status', '--porcelain']), '');
  });

  it('commits nothing when the branch already holds that version', () => {
    setVersion({
      repo,
      baseRef: 'main',
      scope: 'revision',
      bot: BOT,
      ...RELEASE,
    });
    const before = git(repo, ['rev-parse', 'HEAD']);

    const result = setVersion({
      repo,
      baseRef: 'main',
      scope: 'revision',
      bot: BOT,
      ...RELEASE,
    });

    assert.deepEqual(result, { version: '1.2.4', committed: false });
    assert.equal(git(repo, ['rev-parse', 'HEAD']), before);
  });

  it('writes the release into both change logs, in the commit of the version', () => {
    setVersion({ repo, baseRef: 'main', scope: 'minor', bot: BOT, ...RELEASE });

    const section = '## 1.3.0 - 2026-01-02\n\n- Fixed: a.\n';
    assert.equal(
      readFileSync(join(repo, CHANGE_LOG), 'utf8'),
      `# Change log\n\n${section}`,
    );
    assert.equal(readFileSync(join(repo, HISTORY), 'utf8'), section);
    assert.deepEqual(
      git(repo, ['show', '--name-only', '--format=', 'HEAD']).split('\n'),
      [CHANGE_LOG, 'package-lock.json', 'package.json', HISTORY],
    );
    assert.equal(git(repo, ['status', '--porcelain']), '');
  });

  it('puts the release above the releases the change logs already have', () => {
    const older = '## 1.2.3 - 2025-12-01\n\n- Fixed: c.\n';
    write(repo, CHANGE_LOG, `# Change log\n\n${older}`);
    write(repo, HISTORY, older);
    commitAll(repo, 'Change logs');

    setVersion({ repo, baseRef: 'main', scope: 'minor', bot: BOT, ...RELEASE });

    const section = '## 1.3.0 - 2026-01-02\n\n- Fixed: a.\n';
    assert.equal(
      readFileSync(join(repo, CHANGE_LOG), 'utf8'),
      `# Change log\n\n${section}\n${older}`,
    );
    assert.equal(
      readFileSync(join(repo, HISTORY), 'utf8'),
      `${section}\n${older}`,
    );
  });

  it('replaces the entries of its release when they change, in a new commit', () => {
    setVersion({ repo, baseRef: 'main', scope: 'minor', bot: BOT, ...RELEASE });

    const result = setVersion({
      repo,
      baseRef: 'main',
      scope: 'minor',
      bot: BOT,
      ...RELEASE,
      entries: ['Fixed: b.', 'Added: c.'],
      today: '2026-01-03',
    });

    assert.deepEqual(result, { version: '1.3.0', committed: true });
    assert.equal(
      readFileSync(join(repo, HISTORY), 'utf8'),
      '## 1.3.0 - 2026-01-03\n\n- Fixed: b.\n- Added: c.\n',
    );
  });

  it('writes a VERSION file, and no history where there is no page on the website', () => {
    git(repo, ['rm', '-q', '-r', 'package.json', 'package-lock.json', 'site']);
    write(repo, 'VERSION', '1.2.3\n');
    commitAll(repo, 'Not a package');
    git(repo, ['branch', '-f', 'main', 'HEAD']);

    const result = setVersion({
      ...RELEASE,
      repo,
      baseRef: 'main',
      versionFile: 'VERSION',
      scope: 'minor',
      bot: BOT,
    });

    assert.deepEqual(result, { version: '1.3.0', committed: true });
    assert.equal(readFileSync(join(repo, 'VERSION'), 'utf8'), '1.3.0\n');
    assert.deepEqual(
      git(repo, ['show', '--name-only', '--format=', 'HEAD']).split('\n'),
      [CHANGE_LOG, 'VERSION'],
    );
  });
});

const TARGET = { baseRef: 'main', versionFile: 'package.json' } as const;

describe('wantedVersion', () => {
  let repo = '';

  beforeEach(() => {
    repo = makeRepo('1.2.3');
  });

  afterEach(() => {
    removeRepo(repo);
  });

  it('counts from the package version of the target branch', () => {
    assert.equal(wantedVersion({ ...TARGET, repo, scope: 'major' }), '2.0.0');
  });

  it('counts from a release tag that is higher than the package version', () => {
    git(repo, ['tag', 'v1.4.0']);
    git(repo, ['tag', 'v9.0.0-rc.1']);

    assert.equal(
      wantedVersion({ ...TARGET, repo, scope: 'revision' }),
      '1.4.1',
    );
  });

  it('counts from 0.0.0 on a target that has no version file yet', () => {
    git(repo, ['rm', '-q', 'package.json', 'package-lock.json']);
    commitAll(repo, 'Nothing yet');

    assert.equal(wantedVersion({ ...TARGET, repo, scope: 'major' }), '0.1.0');
  });

  it('leaves out a tag that the target branch does not hold', () => {
    git(repo, ['checkout', '-q', '-b', 'other']);
    write(repo, 'b.txt', 'b\n');
    commitAll(repo, 'Add b');
    git(repo, ['tag', 'v5.0.0']);

    assert.equal(
      wantedVersion({ ...TARGET, repo, scope: 'revision' }),
      '1.2.4',
    );
  });

  it('counts each older line from its own releases, next to the newest one', () => {
    for (const [major, last] of [
      [2, 'v2.4.0'],
      [3, 'v3.0.47'],
      [12, 'v12.0.9'],
    ] as const) {
      git(repo, ['checkout', '-q', '-b', `main_v${String(major)}`, 'main']);
      write(repo, 'line.txt', last);
      commitAll(repo, last);
      git(repo, ['tag', last]);
    }
    git(repo, ['checkout', '-q', 'main']);
    write(repo, 'line.txt', 'newest');
    commitAll(repo, 'Newest');
    git(repo, ['tag', 'v13.1.0']);

    const next = ['main_v2', 'main_v3', 'main_v12', 'main'].map(baseRef =>
      wantedVersion({ ...TARGET, repo, baseRef, scope: 'minor' }),
    );

    assert.deepEqual(next, ['2.5.0', '3.1.0', '12.1.0', '13.2.0']);
  });

  it('refuses a major change on the branch of an older line', () => {
    git(repo, ['branch', 'main_v1']);

    assert.throws(
      () =>
        wantedVersion({
          ...TARGET,
          repo,
          baseRef: 'main_v1',
          scope: 'major',
        }),
      /2\.0\.0, which does not belong on main_v1/u,
    );
  });
});

describe('set-version command line', () => {
  const env = {
    BASE_REF: 'main',
    BOT_NAME: BOT.name,
    BOT_EMAIL: BOT.email,
    BODY: '## Change log\n- Fixed: a.\n',
  };
  const now = new Date('2026-01-02T23:59:59Z');
  let repo = '';

  // The subjects of the commits the branch has on top of main, newest first.
  function onTop(): readonly string[] {
    return git(repo, ['log', '--format=%s', 'main..HEAD']).split('\n');
  }

  // Moves main on by one commit that writes the file, and goes back to the branch.
  function moveMain(file: string, text: string): void {
    git(repo, ['checkout', '-q', 'main']);
    write(repo, file, text);
    commitAll(repo, `Write ${file}`);
    git(repo, ['checkout', '-q', 'change']);
  }

  beforeEach(() => {
    repo = makeRepo('1.2.3');
    git(repo, ['checkout', '-q', '-b', 'change']);
    write(repo, 'a.txt', 'a\n');
    commitAll(repo, 'Add a');
  });

  afterEach(() => {
    removeRepo(repo);
  });

  it('sets the version, and leaves a branch that already holds it as it is', () => {
    assert.equal(
      main(['minor'], env, { repo, now }),
      'version: 1.3.0 (committed)',
    );
    const tip = git(repo, ['rev-parse', 'HEAD']);

    assert.equal(
      main(['minor'], env, { repo, now }),
      'version: 1.3.0 (unchanged)',
    );
    assert.equal(git(repo, ['rev-parse', 'HEAD']), tip);
  });

  it('sets 1.0.0 on a project in version 0 when it is asked for, with its change log', () => {
    moveMain('package.json', '{ "name": "sample", "version": "0.4.2" }\n');

    assert.equal(
      main(['stable'], env, { repo, now }),
      'version: 1.0.0 (committed)',
    );
    assert.deepEqual(onTop(), ['Set version to 1.0.0', 'Add a']);
    assert.match(
      git(repo, ['show', 'HEAD:CHANGELOG.md']),
      /1\.0\.0[\s\S]*Fixed: a\./u,
    );
    // The next turn without the request goes back to version 0.
    assert.equal(
      main(['revision'], env, { repo, now }),
      'version: 0.4.3 (committed)',
    );
  });

  describe('with versions that are numbers', () => {
    const numbered = { ...env, VERSION_FILE: 'number' };
    const NEXT = 'version: the next number, set after the merge';

    it('puts the branch on its target, and adds no commit', () => {
      moveMain('b.txt', 'b\n');

      assert.equal(main(['minor'], numbered, { repo, now }), NEXT);
      assert.deepEqual(onTop(), ['Add a']);
      assert.ok(
        gitSucceeds(repo, ['merge-base', '--is-ancestor', 'main', 'HEAD']),
      );
      assert.equal(git(repo, ['status', '--porcelain']), '');
    });

    it('leaves a branch that is on its target as it is', () => {
      const tip = git(repo, ['rev-parse', 'HEAD']);

      main(['minor'], numbered, { repo, now });

      assert.equal(git(repo, ['rev-parse', 'HEAD']), tip);
    });

    it('still asks for the change log entries', () => {
      assert.equal(main(['--preview', 'major'], numbered, { repo, now }), NEXT);
      assert.throws(
        () =>
          main(
            ['--preview', 'major'],
            { ...numbered, BODY: '' },
            { repo, now },
          ),
        /Change log: missing/u,
      );
    });

    it('refuses 1.0.0, and the branch of an older major version', () => {
      assert.throws(
        () => main(['stable'], numbered, { repo, now }),
        /has no 1\.0\.0/u,
      );
      assert.throws(
        () =>
          main(
            ['--preview', 'minor'],
            { ...numbered, BASE_REF: 'main_v1' },
            { repo, now },
          ),
        /releases only main/u,
      );
    });
  });

  it('sets the version of a branch named like a file it holds', () => {
    git(repo, ['checkout', '-q', '-b', 'notes']);
    write(repo, 'notes', 'a\n');
    commitAll(repo, 'Add notes');

    assert.equal(
      main(['minor'], env, { repo, now }),
      'version: 1.3.0 (committed)',
    );
    assert.deepEqual(onTop(), ['Set version to 1.3.0', 'Add notes', 'Add a']);
  });

  it('puts the version commit last, on top of the target branch as it is now', () => {
    moveMain('b.txt', 'b\n');

    main(['minor'], env, { repo, now });

    assert.deepEqual(onTop(), ['Set version to 1.3.0', 'Add a']);
    assert.ok(
      gitSucceeds(repo, ['merge-base', '--is-ancestor', 'main', 'HEAD']),
    );
    assert.equal(git(repo, ['status', '--porcelain']), '');
  });

  it('replaces a version commit that a newer release on the target branch made stale', () => {
    main(['minor'], env, { repo, now });
    moveMain('package.json', '{ "name": "sample", "version": "1.3.0" }\n');

    assert.equal(
      main(['revision'], env, { repo, now }),
      'version: 1.3.1 (committed)',
    );
    assert.deepEqual(onTop(), ['Set version to 1.3.1', 'Add a']);
  });

  it('says why when the branch does not apply on the target, and leaves it as it was', () => {
    moveMain('a.txt', 'not a\n');
    const before = git(repo, ['rev-parse', 'HEAD']);

    assert.equal(
      main(['minor'], env, { repo, now }),
      'needs hands: conflict in "Add a"',
    );
    assert.equal(git(repo, ['rev-parse', 'HEAD']), before);
    assert.equal(git(repo, ['status', '--porcelain']), '');
  });

  it('writes the entries of the description under the day of the call, in UTC', () => {
    main(['minor'], env, { repo, now });

    assert.equal(
      readFileSync(join(repo, HISTORY), 'utf8'),
      '## 1.3.0 - 2026-01-02\n\n- Fixed: a.\n',
    );
  });

  it('writes the default entry for a description without a change log', () => {
    const dependencyBot = {
      ...env,
      BODY: 'Bumps a from 1 to 2.',
      DEFAULT_ENTRY: 'Internal: Bump a from 1 to 2',
    };

    main(['revision'], dependencyBot, { repo, now });

    assert.equal(
      readFileSync(join(repo, HISTORY), 'utf8'),
      '## 1.2.4 - 2026-01-02\n\n- Internal: Bump a from 1 to 2\n',
    );
  });

  it('with --preview, prints the version a merge now would get, and changes nothing', () => {
    const before = git(repo, ['rev-parse', 'HEAD']);

    assert.equal(
      main(['--preview', 'minor'], env, { repo, now }),
      'version: 1.3.0',
    );
    assert.equal(git(repo, ['rev-parse', 'HEAD']), before);
  });

  it.each([[['minor']], [['--preview', 'minor']]])(
    'with %j, refuses a description without a change log, and changes nothing',
    args => {
      const before = git(repo, ['rev-parse', 'HEAD']);

      assert.throws(
        () => main(args, { ...env, BODY: 'A fix.' }, { repo, now }),
        {
          message: /^Change log: missing\. Add a section "## Change log"/u,
        },
      );
      assert.equal(git(repo, ['rev-parse', 'HEAD']), before);
      assert.equal(git(repo, ['status', '--porcelain']), '');
    },
  );

  it('refuses to set the version without the identity of the bot', () => {
    assert.throws(
      () =>
        main(['minor'], { BASE_REF: 'main', BODY: env.BODY }, { repo, now }),
      /BOT_NAME and BOT_EMAIL are required/,
    );
  });

  it.each([
    ['without a scope', []],
    ['with --preview and no scope', ['--preview']],
  ])('refuses a command line %s, and says how it is used', (_what, args) => {
    assert.throws(() => main(args, env, { repo, now }), {
      message:
        'usage: set-version.mts [--preview] <revision|minor|major|stable>',
    });
  });

  it.each([[['patch']], [['--preview', 'patch']]])(
    'refuses the unknown scope of %j',
    args => {
      assert.throws(() => main(args, env, { repo, now }), {
        message: 'scope "patch" is not revision, minor or major',
      });
    },
  );

  it('refuses a target branch that is set and empty', () => {
    assert.throws(
      () => main(['minor'], { ...env, BASE_REF: '' }, { repo, now }),
      {
        message:
          'BASE_REF is not valid. Name the target branch as this clone knows it, ' +
          'or leave BASE_REF out for origin/main.',
      },
    );
  });

  it('counts from origin/main when no target branch is named', () => {
    git(repo, ['update-ref', 'refs/remotes/origin/main', 'main']);
    assert.equal(
      main(['--preview', 'revision'], { BODY: env.BODY }, { repo, now }),
      'version: 1.2.4',
    );
  });
});
