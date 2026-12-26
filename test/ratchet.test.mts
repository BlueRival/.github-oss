import assert from 'node:assert/strict';
import { describe, it } from 'vitest';
import { ratchetReport } from '../scripts/ratchet.mts';

describe('ratchetReport', () => {
  it('warns when the tests took longer than the limit', () => {
    assert.deepEqual(ratchetReport('The tests', 11 * 60 + 30, 10), {
      level: 'warning',
      text: 'The tests took 11.5 minutes, over the limit of 10 minutes in .github/pipeline.json.',
    });
  });

  it('says how far the limit can come down when the tests took a whole minute less', () => {
    assert.deepEqual(ratchetReport('The tests', 7 * 60 + 40, 10), {
      level: 'notice',
      text: 'The tests took 7.7 minutes. The limit in .github/pipeline.json can come down from 10 to 8 minutes.',
    });
  });

  it('only reports the time when it is within a minute of the limit', () => {
    assert.deepEqual(ratchetReport('The tests', 9 * 60 + 10, 10), {
      level: 'notice',
      text: 'The tests took 9.2 minutes, within the limit of 10 minutes in .github/pipeline.json.',
    });
  });
});
