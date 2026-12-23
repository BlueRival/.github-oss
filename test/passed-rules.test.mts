import { describe, expect, it } from 'vitest';
import { notPassed } from '../scripts/passed-rules.mts';

const JOBS = ['plan', 'check', 'test', 'build', 'real', 'scan'];
const ok = Object.fromEntries(
  JOBS.map(name => [name, { result: 'success' } as const]),
);

describe('notPassed', () => {
  it('passes when every job succeeded', () => {
    expect(notPassed(ok, [])).toStrictEqual([]);
  });

  it.each(
    JOBS.flatMap(name =>
      (['failure', 'cancelled', 'skipped'] as const).map(
        result => [name, result] as const,
      ),
    ),
  )('does not pass when %s ends as %s', (name, result) => {
    expect(notPassed({ ...ok, [name]: { result } }, [])).toStrictEqual([
      `${name}: ${result}`,
    ]);
  });

  it('lets a job that the settings leave out be skipped, and not fail', () => {
    const skipped = { ...ok, real: { result: 'skipped' } } as const;
    const failed = { ...ok, real: { result: 'failure' } } as const;
    expect(notPassed(skipped, ['real'])).toStrictEqual([]);
    expect(notPassed(failed, ['real'])).toStrictEqual(['real: failure']);
  });

  it('does not pass without any job', () => {
    expect(notPassed({}, [])).toStrictEqual(['no job ran']);
  });
});
