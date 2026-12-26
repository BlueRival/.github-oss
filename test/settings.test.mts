import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { z } from 'zod';

// Runs a script as a workflow does, and returns how it ended.
function run(
  script: string,
  input: string,
  environment: Readonly<Record<string, string>>,
) {
  const path = fileURLToPath(new URL(`../scripts/${script}`, import.meta.url));
  const { status, stdout, stderr } = spawnSync(process.execPath, [path], {
    input,
    encoding: 'utf8',
    env: { PATH: process.env['PATH'], ...environment },
  });
  return { status, stdout, stderr };
}

describe('settings.mts', () => {
  it('prints what the workflow needs, and which jobs the project leaves out', () => {
    const ran = run(
      'settings.mts',
      JSON.stringify({
        version: 'VERSION',
        check: ['make lint'],
        test: { run: 'make test', on: [{}] },
        publish: ['github-release'],
      }),
      { PARTIAL: 'false' },
    );

    expect(ran.stderr).toBe('');
    expect(ran.stdout.trim().split('\n')).toStrictEqual([
      'version_file=VERSION',
      'release_on=[]',
      'setup=true',
      'check=["make lint"]',
      'test=[{"name":"Test","runner":"ubuntu-latest","freebsd":"","node":"","run":"make test"}]',
      'coverage=',
      'build=',
      'files=',
      'packages=',
      'real=[]',
      'left_out=["build","repositories","real"]',
      'publish=["github-release"]',
      'codeql=["actions"]',
      'outside=[]',
      'minutes=',
      'release_minutes=',
      'nightly=[]',
      'tell=[]',
      'openpgp=',
      'approved_updates=[]',
    ]);
  });

  it('fails and names the field that is wrong', () => {
    const ran = run('settings.mts', '{"version":"VERSION"}', {});

    expect(ran.status).toBe(1);
    expect(ran.stdout).toBe('');
    expect(ran.stderr).toMatch(
      /^\.github\/pipeline\.json is not valid:\n {2}check: /u,
    );
  });

  it('refuses a command that would add a second line to the output', () => {
    const ran = run(
      'settings.mts',
      JSON.stringify({
        version: 'VERSION',
        setup: 'true\nfiles=other',
        check: ['true'],
        test: { run: 'true', on: [{}] },
      }),
      {},
    );

    expect(ran.status).toBe(1);
    expect(ran.stderr).toContain('setup: must be one line');
  });
});

describe('passed.mts', () => {
  it('fails, and names the job, when one was skipped', () => {
    const ran = run('passed.mts', '', {
      NEEDS: '{"test":{"result":"skipped","outputs":{}}}',
      LEFT_OUT: '[]',
    });

    expect(ran.status).toBe(1);
    expect(ran.stderr).toBe('Not passed. test: skipped\n');
  });

  it('succeeds when each job succeeded or is left out', () => {
    const ran = run('passed.mts', '', {
      NEEDS: '{"test":{"result":"success"},"real":{"result":"skipped"}}',
      LEFT_OUT: '["real"]',
    });

    expect(ran.status).toBe(0);
  });

  it.each([
    ['true', ['Test']],
    ['false', ['Test', 'Test (macOS arm64)']],
  ])('with PARTIAL=%s runs %j', (partial, names) => {
    const ran = run(
      'settings.mts',
      JSON.stringify({
        version: 'VERSION',
        check: ['make lint'],
        test: { run: 'make test', on: [{}, { system: 'macos-arm64' }] },
        publish: ['github-release'],
      }),
      { PARTIAL: partial },
    );

    const line = ran.stdout.split('\n').find(each => each.startsWith('test='));
    const tests = z
      .array(z.object({ name: z.string() }))
      .parse(JSON.parse(line?.slice('test='.length) ?? ''));
    expect(tests.map(({ name }) => name)).toStrictEqual(names);
  });
});
