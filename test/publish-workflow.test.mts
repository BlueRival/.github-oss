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
  it.each(['ready', 'npm', 'next', 'time', 'sign', 'github', 'tell'])(
    'runs %s although a job before it was skipped',
    id => {
      expect(JOBS.get(id)).toMatch(
        /^ {4}if: >-\n {6}!cancelled\(\) && needs\./mu,
      );
    },
  );

  // npm took 56 minutes to show a version on 2026-12-27. The job was cancelled at 30, and every
  // release after it stopped. A project with two packages still waits between them.
  it('waits up to 2 hours for npm to show the first of two packages', () => {
    const limit = /^ {4}timeout-minutes: (?<minutes>\d+)$/mu.exec(
      JOBS.get('npm') ?? '',
    );
    expect(Number(limit?.groups?.['minutes'])).toBeGreaterThanOrEqual(120);
  });

  // npm shows a version minutes after it accepted the package, and nothing waits for that.
  it('measures a release with the time at which npm accepted it', () => {
    expect(JOBS.get('npm')).toContain(
      '      accepted: ${{ steps.publish.outputs.accepted }}\n',
    );
    expect(JOBS.get('time')).toContain(
      'PUBLISHED: ${{ needs.npm.outputs.accepted }}\n',
    );
    expect(JOBS.get('time')).not.toContain('npm view');
  });

  // rerun-rules.mts knows these two jobs by their names.
  it('keeps the names that the decision to run again reads', () => {
    expect(JOBS.get('source')).toContain('    name: The tag is a merge\n');
    expect(JOBS.get('npm')).toContain('    name: Publish to npm\n');
  });

  const holdersOf = (secret: string): readonly string[] =>
    [...JOBS]
      .filter(([, text]) => text.includes(`secrets.${secret}`))
      .map(([id]) => id);

  it('never has a signing key and the upload key in the same job', () => {
    expect(holdersOf('SIGNING_OPENPGP_SUBKEY')).toEqual(['checksums', 'sign']);
    expect(holdersOf('SIGNING_ALPINE_KEY')).toEqual(['sign']);
    expect(holdersOf('UPLOAD_SSH_KEY')).toEqual(['fetch', 'upload']);
  });

  it.each(['checksums', 'fetch', 'sign', 'upload'])(
    'runs nothing of the project in %s, which holds a key',
    id => {
      expect(JOBS.get(id)).toContain('    environment: publish\n');
      expect(JOBS.get(id)).toContain('    permissions: {}\n');
      expect(JOBS.get(id)).not.toMatch(
        /actions\/checkout|\.github\/hooks|COMMAND|SETUP/u,
      );
    },
  );

  it('signs only after the packages were built and tested in the same run', () => {
    expect(JOBS.get('sign')).toContain("needs.packages.result == 'success'");
    expect(JOBS.get('packages')).toContain(
      'uses: ./.github/workflows/check.yml',
    );
    expect(JOBS.get('packages')).not.toContain('secrets');
    expect(JOBS.get('source')).toContain('name: The run is on the tag');
  });

  // Without this, a failed upload would still announce the version.
  it.each(['github', 'tell'])('waits in %s for the upload', id => {
    expect(JOBS.get(id)).toContain("(needs.upload.result == 'success' ||");
  });
});
