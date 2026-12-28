import { describe, expect, it } from 'vitest';
import {
  behind,
  unpublishedSuccessor,
} from '../scripts/next-release-rules.mts';

describe('unpublishedSuccessor', () => {
  it('gives the version just above, when npm does not have it', () => {
    const tagged = ['1.9.9', '1.10.0', '1.10.1', '2.0.0', '1.10.0-rc.1'];

    expect(unpublishedSuccessor('1.9.9', tagged, ['1.9.9'])).toBe('1.10.0');
    expect(unpublishedSuccessor('1.10.1', tagged, ['1.10.1'])).toBe('2.0.0');
  });

  it('gives nothing when npm has it, or when there is none', () => {
    const tagged = ['1.0.0', '1.0.1'];

    expect(unpublishedSuccessor('1.0.0', tagged, tagged)).toBeUndefined();
    expect(unpublishedSuccessor('1.0.1', tagged, tagged)).toBeUndefined();
  });
});

describe('behind', () => {
  it('gives the versions above what npm has, in every major version', () => {
    expect(
      behind(['3.0.1', '3.0.2', '4.0.0', '4.0.1'], ['3.0.1', '4.0.0']),
    ).toStrictEqual(['3.0.2', '4.0.1']);
  });

  it('gives the first version of a new major version', () => {
    expect(behind(['4.0.0', '5.0.0'], ['4.0.0'])).toStrictEqual(['5.0.0']);
  });

  // Most projects have such tags, from before they released this way.
  it('leaves out what npm never got and never will', () => {
    expect(
      behind(['0.9.0', '1.0.0', '1.0.1', '1.0.2'], ['1.0.0', '1.0.2']),
    ).toStrictEqual([]);
  });
});
