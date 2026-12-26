// Prints CHECKS, with the checks of a run that is being replaced as pending (merge-rules.mts).
// CHECKS is the JSON list that `gh pr checks` prints, and RUNS the JSON list of the workflow runs
// on the same commit, each with id, number, workflow, event and status, read before CHECKS.

import { z } from 'zod';
import { checksSchema } from './checks-schema.mts';
import { currentChecks } from './merge-rules.mts';
import { parseWith } from './parse.mts';

const MAX_TEXT = 200;
const MAX_RUNS = 100;
const MAX_INPUT = 200_000;

const environmentSchema = z.object({
  CHECKS: z.string().max(MAX_INPUT),
  RUNS: z.string().max(MAX_INPUT),
});

const runsSchema = z
  .array(
    z.object({
      id: z.number().int(),
      number: z.number().int(),
      workflow: z.number().int(),
      event: z.string().max(MAX_TEXT),
      status: z.string().max(MAX_TEXT),
    }),
  )
  .max(MAX_RUNS);

try {
  const input = parseWith(
    environmentSchema,
    // Only these variables, read by name: the rest of the environment may hold secrets.
    { CHECKS: process.env['CHECKS'], RUNS: process.env['RUNS'] },
    'CHECKS or RUNS is not valid',
  );
  const checks = parseWith(
    checksSchema,
    JSON.parse(input.CHECKS),
    'CHECKS is not a list of checks',
  );
  const runs = parseWith(
    runsSchema,
    JSON.parse(input.RUNS),
    'RUNS is not a list of runs',
  );
  console.log(JSON.stringify(currentChecks(checks, runs)));
} catch (caught) {
  if (!(caught instanceof Error)) {
    throw caught;
  }
  console.error(caught.message);
  process.exitCode = 1;
}
