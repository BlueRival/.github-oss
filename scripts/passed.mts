// Fails unless every job of a stage passed. NEEDS is GitHub's `needs` context as JSON, and
// LEFT_OUT a JSON list of the jobs that the settings of the project leave out.

import { z } from 'zod';
import { parseWith } from './parse.mts';
import { notPassed } from './passed-rules.mts';

const MAX_INPUT = 1_000_000;

const environmentSchema = z.object({
  NEEDS: z.string().max(MAX_INPUT),
  LEFT_OUT: z.string().max(MAX_INPUT),
});

const needsSchema = z.record(
  z.string().max(200),
  z.object({ result: z.enum(['success', 'failure', 'cancelled', 'skipped']) }),
);

try {
  const input = parseWith(
    environmentSchema,
    // Only these variables, read by name: the rest of the environment may hold secrets.
    { NEEDS: process.env['NEEDS'], LEFT_OUT: process.env['LEFT_OUT'] },
    'NEEDS or LEFT_OUT is not valid',
  );
  const problems = notPassed(
    parseWith(needsSchema, JSON.parse(input.NEEDS), 'NEEDS is not valid'),
    parseWith(
      z.array(z.string().max(200)),
      JSON.parse(input.LEFT_OUT),
      'LEFT_OUT is not a list of jobs',
    ),
  );
  if (problems.length > 0) {
    throw new Error(`Not passed. ${problems.join(', ')}`);
  }
  console.log('Every job passed.');
} catch (caught) {
  if (!(caught instanceof Error)) {
    throw caught;
  }
  console.error(caught.message);
  process.exitCode = 1;
}
