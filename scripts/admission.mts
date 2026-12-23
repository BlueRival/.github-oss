// Prints the admin whose approval lets a pull request into the release queue, or nothing when
// no approval counts. HEAD is the head commit of the pull request now, BOT_NAME the login of
// the release bot, FORK whether the pull request comes from a fork, and APPROVALS a JSON list of
// approvals, each with the login, the role in the repository, the commit it was given on, and
// how it was given.

import { z } from 'zod';
import { admittedBy } from './admission-rules.mts';
import { parseWith } from './parse.mts';

const MAX_TEXT = 200;
const MAX_APPROVALS = 256;
const MAX_INPUT = 100_000;

const environmentSchema = z.object({
  HEAD: z.string().max(MAX_TEXT),
  BOT_NAME: z.string().max(MAX_TEXT),
  FORK: z.enum(['true', 'false']),
  APPROVALS: z.string().max(MAX_INPUT),
});

const approvalsSchema = z
  .array(
    z.object({
      login: z.string().max(MAX_TEXT),
      role: z.string().max(MAX_TEXT),
      commit: z.string().max(MAX_TEXT),
      by: z.enum(['review', 'label', 'hand']),
    }),
  )
  .max(MAX_APPROVALS);

try {
  const input = parseWith(
    environmentSchema,
    // Only these variables, read by name: the rest of the environment may hold secrets.
    {
      HEAD: process.env['HEAD'],
      BOT_NAME: process.env['BOT_NAME'],
      FORK: process.env['FORK'],
      APPROVALS: process.env['APPROVALS'],
    },
    'HEAD, BOT_NAME, FORK or APPROVALS is not valid',
  );
  const approvals = parseWith(
    approvalsSchema,
    JSON.parse(input.APPROVALS),
    'APPROVALS is not a list of approvals',
  );
  const by = admittedBy(approvals, {
    head: input.HEAD,
    bot: input.BOT_NAME,
    fork: input.FORK === 'true',
  });
  if (by !== undefined) {
    console.log(by);
  }
} catch (caught) {
  if (!(caught instanceof Error)) {
    throw caught;
  }
  console.error(caught.message);
  process.exitCode = 1;
}
