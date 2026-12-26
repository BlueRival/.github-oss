import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { git } from '../scripts/git.mts';
import { commitAll, makeRepo, removeRepo, write } from './repo.mts';

const SCRIPT = fileURLToPath(
  new URL('../scripts/target-settings.sh', import.meta.url),
);
const FILE = '.github/pipeline.json';

describe('target-settings.sh', () => {
  let repo = '';

  // main_v1 was started before main got its settings.
  beforeEach(() => {
    repo = makeRepo('1.2.3');
    git(repo, ['branch', 'main_v1']);
  });
  afterEach(() => {
    removeRepo(repo);
  });

  function run(target: string, ...first: readonly string[]) {
    const { status, stdout, stderr } = spawnSync(
      'bash',
      [SCRIPT, target, 'main', ...first],
      { cwd: repo, encoding: 'utf8' },
    );
    return { status, stdout, stderr };
  }

  function addSettings(branch: string, text: string): void {
    git(repo, ['checkout', '-q', branch]);
    write(repo, FILE, text);
    commitAll(repo, `Settings of ${branch}`);
  }

  it('prints the settings of the target branch', () => {
    addSettings('main', 'of main');
    addSettings('main_v1', 'of main_v1');

    expect(run('main_v1')).toStrictEqual({
      status: 0,
      stdout: 'of main_v1',
      stderr: '',
    });
  });

  it('prints those of the default branch while the target has none, and says so', () => {
    addSettings('main', 'of main');

    expect(run('main_v1')).toStrictEqual({
      status: 0,
      stdout: 'of main',
      stderr: `main_v1 has no ${FILE}: using the one of main.\n`,
    });
  });

  it('fails when neither has any', () => {
    const { status, stderr } = run('main');

    expect(status).toBe(1);
    expect(stderr).toContain(`main has no ${FILE}`);
  });

  // The first pull request of a new repository is what puts the file on main.
  it('prints those of the approved commit when no branch has any yet, and says so', () => {
    git(repo, ['checkout', '-q', '-b', 'first']);
    addSettings('first', 'of first');

    expect(run('main', 'first')).toStrictEqual({
      status: 0,
      stdout: 'of first',
      stderr: `main has no ${FILE} yet: using the one of the approved commit.\n`,
    });
  });

  it.each(['main', 'main_v1'])(
    'never prints those of the approved commit once main has some, for %s',
    target => {
      git(repo, ['checkout', '-q', '-b', 'change', 'main']);
      addSettings('change', 'of change');
      addSettings('main', 'of main');

      expect(run(target, 'change').stdout).toBe('of main');
    },
  );

  it('fails when the approved commit has none either', () => {
    expect(run('main', 'main_v1').status).toBe(1);
  });

  it('fails when the default branch does not exist, whatever the approved commit has', () => {
    git(repo, ['checkout', '-q', '-b', 'first']);
    addSettings('first', 'of first');
    git(repo, ['branch', '-D', 'main']);

    expect(run('main_v1', 'first').status).not.toBe(0);
  });

  it('fails when the target branch does not exist', () => {
    addSettings('main', 'of main');

    expect(run('main_v2').status).not.toBe(0);
  });
});
