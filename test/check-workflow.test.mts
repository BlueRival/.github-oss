import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

const WORKFLOW = readFileSync(
  new URL('../.github/workflows/check.yml', import.meta.url),
  'utf8',
);

describe('check.yml', () => {
  // GitHub skips a job when any job before it was skipped, unless its condition says otherwise.
  // Most projects have no package repositories, so their real runs would be skipped, and the
  // checks could never pass.
  it('runs the real runs although a project has no package repositories', () => {
    const real = /^ {2}real:\n(?:(?: {4}.*)?\n)+/mu.exec(WORKFLOW)?.[0];

    expect(real).toMatch(/^ {4}if: >-\n {6}!cancelled\(\) && needs\./mu);
    expect(real).toContain("needs.repositories.result == 'skipped'");
  });

  // With an input for the commit, a run on main could check out code that nobody approved.
  it('takes no input: it checks the commit of the run', () => {
    expect(WORKFLOW).toContain('on:\n  workflow_call:\n\npermissions:');
    expect(WORKFLOW).not.toMatch(/inputs\.|^ +ref:/mu);
  });

  it('holds no key: no job of it reads a secret', () => {
    expect(WORKFLOW).not.toMatch(/secrets\.|^ {4}environment:/mu);
  });
});
