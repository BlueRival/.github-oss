// Prints the admin whose approval lets a pull request into the release queue, or nothing when
// no approval counts. HEAD is the head commit of the pull request now, BOT_NAME the login of
// the release bot, FORK whether the pull request comes from a fork, and APPROVALS a JSON list of
// approvals, each with the login, the role in the repository, the commit it was given on, and
// how it was given. For an update that the project approved in advance (admission-rules.mts):
// AUTHOR opened the pull request, BRANCH is its branch, PUSHER pushed to it last, PUSHED is the
// commit they pushed, and APPROVED_UPDATES is the JSON list of branches from the settings.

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
  AUTHOR: z.string().max(MAX_TEXT).default(''),
  BRANCH: z.string().max(MAX_INPUT).default(''),
  PUSHER: z.string().max(MAX_TEXT).default(''),
  PUSHED: z.string().max(MAX_TEXT).default(''),
  APPROVED_UPDATES: z.string().max(MAX_INPUT).default('[]'),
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
      AUTHOR: process.env['AUTHOR'],
      BRANCH: process.env['BRANCH'],
      PUSHER: process.env['PUSHER'],
      PUSHED: process.env['PUSHED'],
      APPROVED_UPDATES: process.env['APPROVED_UPDATES'],
    },
    'HEAD, BOT_NAME, FORK, APPROVALS or a fact about the update is not valid',
  );
  const approvals = parseWith(
    approvalsSchema,
    JSON.parse(input.APPROVALS),
    'APPROVALS is not a list of approvals',
  );
  const approvedUpdates = parseWith(
    z.array(z.string().max(MAX_INPUT)).max(MAX_APPROVALS),
    JSON.parse(input.APPROVED_UPDATES),
    'APPROVED_UPDATES is not a list of branches',
  );
  const by = admittedBy(approvals, {
    head: input.HEAD,
    bot: input.BOT_NAME,
    fork: input.FORK === 'true',
    update: {
      author: input.AUTHOR,
      branch: input.BRANCH,
      pusher: input.PUSHER,
      pushed: input.PUSHED,
      approvedUpdates,
    },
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
