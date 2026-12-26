import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

const WORKFLOW = readFileSync(
  new URL('../.github/workflows/queue.yml', import.meta.url),
  'utf8',
);

describe('the queue workflow', () => {
  // Otherwise the public could choose the settings that its own first pull request is held to.
  it('gives the settings script no commit of a fork', () => {
    expect(WORKFLOW).toContain(
      'first=()\n          if [ "$FORK" != true ]; then first=("$OLD"); fi\n',
    );
    expect(WORKFLOW).toContain(
      'target-settings.sh" "$BASE_REF" "origin/$DEFAULT_BRANCH" "${first[@]}"',
    );
  });
});
