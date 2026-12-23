import { describe, expect, it } from 'vitest';
import {
  assertOnLine,
  branchOf,
  lineOf,
  npmTag,
} from '../scripts/line-rules.mts';

describe('lineOf', () => {
  it('reads main as the newest line', () => {
    expect(lineOf('main')).toStrictEqual({ newest: true });
  });

  it.each([2, 3, 12])('reads main_v%i as an older line, and back', major => {
    expect(lineOf(branchOf(major))).toStrictEqual({ newest: false, major });
  });

  it.each([
    'main_v',
    'main_v03',
    'main_v3.1',
    'main_v3x',
    'xmain',
    'feature',
    '',
  ])('refuses "%s"', branch => {
    expect(() => lineOf(branch)).toThrow('holds no release line');
  });
});

describe('assertOnLine', () => {
  it('lets a fix and a feature stay on their older line', () => {
    expect(() => {
      assertOnLine(lineOf('main_v3'), '3.0.48', 'revision');
      assertOnLine(lineOf('main_v3'), '3.1.0', 'minor');
    }).not.toThrow();
  });

  it('refuses a major change on an older line', () => {
    expect(() => {
      assertOnLine(lineOf('main_v3'), '4.0.0', 'major');
    }).toThrow('does not belong on main_v3');
  });

  it('allows a major change on main', () => {
    expect(() => {
      assertOnLine(lineOf('main'), '5.0.0', 'major');
    }).not.toThrow();
  });
});

describe('npmTag', () => {
  it.each([
    ['4.0.1', '4.0.0', 'latest'],
    ['4.0.10', '4.0.9', 'latest'],
    ['5.0.0', '4.9.9', 'latest'],
    ['3.0.48', '4.0.0', 'latest-3'],
    ['2.9.9', '4.0.0', 'latest-2'],
    ['12.0.1', '13.0.0', 'latest-12'],
  ])('publishes %s as asked when latest is %s: %s', (version, latest, tag) => {
    expect(npmTag(version, latest)).toBe(tag);
  });

  it('makes the first release the latest one', () => {
    expect(npmTag('0.0.1')).toBe('latest');
  });

  it('refuses a version that is the latest already', () => {
    expect(() => npmTag('4.0.0', '4.0.0')).toThrow('already on npm');
  });
});
