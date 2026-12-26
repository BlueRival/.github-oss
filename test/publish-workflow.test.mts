import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

const WORKFLOW = readFileSync(
  new URL('../.github/workflows/publish.yml', import.meta.url),
  'utf8',
);

// The text of each job, by its id: a job starts at a line with two spaces and a name.
const JOBS = new Map(
  (WORKFLOW.split(/^jobs:\n/mu)[1] ?? '')
    .split(/^(?= {2}[a-z]+:\n)/mu)
    .flatMap(text => {
      const id = /^ {2}(?<id>[a-z]+):\n/u.exec(text)?.groups?.['id'];
      return id === undefined ? [] : [[id, text] as const];
    }),
);

describe('publish.yml', () => {
  // GitHub skips a job when any job before it was skipped, also one it does not name, unless its
  // condition says otherwise. The job "checksums" is skipped in most projects, so a job after it
  // without its own condition would never publish, and nothing would fail.
  it.each(['ready', 'npm', 'time', 'github', 'tell'])(
    'runs %s although a job before it was skipped',
    id => {
      expect(JOBS.get(id)).toMatch(
        /^ {4}if: >-\n {6}!cancelled\(\) && needs\./mu,
      );
    },
  );

  it('gives the OpenPGP key to one job, which checks out no project and runs none of it', () => {
    const holders = [...JOBS]
      .filter(([, text]) => text.includes('secrets.SIGNING_OPENPGP_SUBKEY'))
      .map(([id]) => id);

    expect(holders).toEqual(['checksums']);
    expect(JOBS.get('checksums')).toContain('    environment: publish\n');
    expect(JOBS.get('checksums')).not.toMatch(
      /actions\/checkout|\.github\/hooks|COMMAND/u,
    );
  });
});
