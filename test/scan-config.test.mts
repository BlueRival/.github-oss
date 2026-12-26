import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

const SCRIPT = fileURLToPath(
  new URL('../scripts/scan-config.mts', import.meta.url),
);

function run(input: string) {
  const { status, stdout, stderr } = spawnSync(process.execPath, [SCRIPT], {
    input,
    encoding: 'utf8',
  });
  return { status, stdout, stderr };
}

const SETTINGS = {
  version: 'package.json',
  check: ['npm run lint'],
  test: { run: 'npm test', on: [{}] },
};

describe('scan-config.mts', () => {
  it('prints the configuration of CodeQL, and says what it leaves out and why', () => {
    const unscanned = [
      { folder: 'site/pages/*/library/', reason: 'Built by Storybook.' },
      { folder: 'site/demo/', reason: 'Built by Vite.' },
    ];

    expect(run(JSON.stringify({ ...SETTINGS, unscanned }))).toStrictEqual({
      status: 0,
      stdout: '{"paths-ignore":["site/pages/*/library/**","site/demo/**"]}\n',
      stderr:
        'Not scanned: site/pages/*/library/ (Built by Storybook.)\n' +
        'Not scanned: site/demo/ (Built by Vite.)\n',
    });
  });

  it('prints an empty line when the project leaves nothing out', () => {
    expect(run(JSON.stringify(SETTINGS))).toStrictEqual({
      status: 0,
      stdout: '\n',
      stderr: '',
    });
  });

  it.each([
    ['the target branch has no settings', ''],
    ['they are not valid', '{"unscanned":[{"folder":"src/","reason":"x"}]}'],
  ])('scans everything, and says so, when %s', (_, input) => {
    const ran = run(input);

    expect(ran).toMatchObject({ status: 0, stdout: '\n' });
    expect(ran.stderr).toMatch(/^Everything is scanned: /u);
  });
});
