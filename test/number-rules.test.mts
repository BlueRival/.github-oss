import { describe, expect, it } from 'vitest';
import {
  getsNumber,
  isNumberTag,
  nextNumber,
} from '../scripts/number-rules.mts';

describe('isNumberTag', () => {
  it.each(['1', '75', '100'])('takes %s', tag => {
    expect(isNumberTag(tag)).toBe(true);
  });

  it.each(['0', '075', 'v75', '1.2.3', '7-rc', '-1', ''])(
    'refuses "%s"',
    tag => {
      expect(isNumberTag(tag)).toBe(false);
    },
  );
});

describe('nextNumber', () => {
  it('follows the highest number, compared as a number', () => {
    expect(nextNumber(['9', '75', '100', '99'])).toBe('101');
  });

  it('starts at 1, and leaves out every other tag', () => {
    expect(nextNumber([])).toBe('1');
    expect(nextNumber(['v80.0.0', 'nightly', '3'])).toBe('4');
  });
});

describe('getsNumber', () => {
  const MERGE = { here: [], message: '', releaseOn: ['program-released'] };

  it('gives a merge one number, and only one', () => {
    expect(getsNumber(MERGE)).toBe(true);
    expect(getsNumber({ ...MERGE, here: ['v1.0.0'] })).toBe(true);
    expect(getsNumber({ ...MERGE, here: ['75'] })).toBe(false);
  });

  it('gives a message that the settings name a number each time', () => {
    const message = { ...MERGE, message: 'program-released', here: ['75'] };

    expect(getsNumber(message)).toBe(true);
    expect(getsNumber({ ...message, message: 'deploy' })).toBe(false);
    expect(getsNumber({ ...message, releaseOn: [] })).toBe(false);
  });
});
