import { spawnSync } from 'node:child_process';
import { existsSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

const SCRIPT = fileURLToPath(
  new URL('../scripts/with-upload-key.sh', import.meta.url),
);

// Prints what a command gets: its address, the ssh command, the key file and who may read it.
const SHOW = `
key="$(sed 's/.* -i \\([^ ]*\\) .*/\\1/' <<< "$RSYNC_RSH")"
known="$(sed 's/.*UserKnownHostsFile=//' <<< "$RSYNC_RSH")"
echo "where $1"
echo "ssh $RSYNC_RSH"
echo "key $key"
echo "mode $(ls -l "$key" | cut -c1-10)"
echo "holds $(cat "$key")"
echo "known $(cat "$known")"
echo "variable \${UPLOAD_KEY-gone}"
`;

describe('with-upload-key.sh', () => {
  let work = '';
  beforeEach(() => {
    work = mkdtempSync(join(tmpdir(), 'with-upload-key-'));
  });
  afterEach(() => {
    rmSync(work, { recursive: true, force: true });
  });

  function run(
    command: readonly string[],
    environment: Readonly<Record<string, string>> = {},
  ) {
    const { status, stdout, stderr } = spawnSync(
      'bash',
      [SCRIPT, 'site@packages.example.org:7022', ...command],
      {
        encoding: 'utf8',
        env: {
          ...process.env,
          UPLOAD_KEY: 'the key',
          KNOWN_HOSTS: 'the machine',
          ...environment,
        },
      },
    );
    return { status, stdout, stderr };
  }

  it('gives the command the address and the key, and trusts only the named machine', () => {
    const { status, stdout, stderr } = run([
      'bash',
      '-euc',
      SHOW,
      'show',
      '@WHERE@',
    ]);

    expect(status, stderr).toBe(0);
    expect(stdout).toContain('where site@packages.example.org:/\n');
    expect(stdout).toContain(' -p 7022 ');
    expect(stdout).toContain(' -o StrictHostKeyChecking=yes ');
    expect(stdout).toContain('mode -rw-------\n');
    expect(stdout).toContain('holds the key\n');
    expect(stdout).toContain('known the machine\n');
    expect(stdout).toContain('variable gone\n');
  });

  it.each([
    ['ends', 'true', 0],
    ['fails', 'exit 7', 7],
  ])('leaves no key behind when the command %s', (_, end, expected) => {
    const { status, stdout } = run([
      'bash',
      '-uc',
      `${SHOW}\n${end}`,
      'show',
      'x',
    ]);

    const key = /^key (?<path>.+)$/mu.exec(stdout)?.groups?.['path'] ?? '';
    expect(status).toBe(expected);
    expect(key).not.toBe('');
    expect(existsSync(key)).toBe(false);
  });

  it.each(['UPLOAD_KEY', 'KNOWN_HOSTS'])(
    'runs nothing without %s, and says what is missing',
    name => {
      const { status, stdout, stderr } = run(['echo', 'ran'], { [name]: '' });

      expect(status).toBe(1);
      expect(stdout).toBe('');
      expect(stderr).toContain(`${name} is empty`);
    },
  );
});
