import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { describe, it } from 'vitest';
import { z } from 'zod';

const reviewSchema = z.object({
  rules: z.tuple([
    z.object({
      type: z.literal('pull_request'),
      parameters: z.object({
        dismiss_stale_reviews_on_push: z.boolean(),
        require_last_push_approval: z.boolean(),
        required_approving_review_count: z.number(),
      }),
    }),
  ]),
});

const { parameters } = reviewSchema.parse(
  JSON.parse(
    readFileSync(new URL('../rules/review.json', import.meta.url), 'utf8'),
  ),
).rules[0];

describe('the rule set "main review"', () => {
  it('keeps the approval on the pull request when the queue pushes its version commit', () => {
    assert.equal(parameters.dismiss_stale_reviews_on_push, false);
  });

  it('still asks for an approval by someone other than the last person who pushed', () => {
    assert.equal(parameters.required_approving_review_count, 1);
    assert.equal(parameters.require_last_push_approval, true);
  });
});
