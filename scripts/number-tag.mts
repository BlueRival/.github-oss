// Prints the number tag that the commit gets, or nothing when it gets none (number-rules.mts).
// TAGS holds every tag of the repository, one a line, and HERE those of the commit. MESSAGE is
// the name of the message that started the run, or empty after a merge. RELEASE_ON is the JSON
// list of messages from the settings.

import { z } from 'zod';
import { getsNumber, nextNumber } from './number-rules.mts';
import { parseWith } from './parse.mts';

const MAX_TAGS = 10_000_000;
const MAX_MESSAGE = 100;
const MAX_LIST = 64;

const linesSchema = z
  .string()
  .max(MAX_TAGS)
  .default('')
  .transform(text => text.split('\n').filter(line => line !== ''));

const environmentSchema = z.object({
  TAGS: linesSchema,
  HERE: linesSchema,
  MESSAGE: z.string().max(MAX_MESSAGE).default(''),
  RELEASE_ON: z.string().max(MAX_LIST * MAX_MESSAGE * 2),
});

const messagesSchema = z.array(z.string().max(MAX_MESSAGE)).max(MAX_LIST);

try {
  const input = parseWith(
    environmentSchema,
    // Only these variables, read by name: the rest of the environment may hold secrets.
    {
      TAGS: process.env['TAGS'],
      HERE: process.env['HERE'],
      MESSAGE: process.env['MESSAGE'],
      RELEASE_ON: process.env['RELEASE_ON'],
    },
    'TAGS, HERE, MESSAGE or RELEASE_ON is not valid',
  );
  const releaseOn = parseWith(
    messagesSchema,
    JSON.parse(input.RELEASE_ON),
    'RELEASE_ON is not a list of messages',
  );
  const { HERE: here, MESSAGE: message, TAGS: tags } = input;
  if (getsNumber({ here, message, releaseOn })) {
    console.log(nextNumber(tags));
  }
} catch (caught) {
  if (!(caught instanceof Error)) {
    throw caught;
  }
  console.error(caught.message);
  process.exitCode = 1;
}
