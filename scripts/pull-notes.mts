// Prints the notes of a release whose version is a number: the change log entries of the pull
// request that it merged, from BODY, its description. DEFAULT_ENTRY is the entry of an author
// that cannot write the section, such as a dependency bot. AGAIN is true when the commit had a
// number before, so this release brings no pull request, only something new from outside.

import { z } from 'zod';
import { parseWith } from './parse.mts';
import { readChangeLog } from './release-rules.mts';

// Generous: longer than a description is, and longer than an entry is.
const MAX_BODY_LENGTH = 100_000;
const MAX_ENTRY_LENGTH = 1000;

const environmentSchema = z.object({
  AGAIN: z.enum(['true', 'false']),
  BODY: z.string().max(MAX_BODY_LENGTH).default(''),
  DEFAULT_ENTRY: z.string().max(MAX_ENTRY_LENGTH).default(''),
});

const FROM_OUTSIDE =
  'A new release of a program that this repository packages.';

try {
  const input = parseWith(
    environmentSchema,
    // Only these variables, read by name: the rest of the environment may hold secrets.
    {
      AGAIN: process.env['AGAIN'],
      BODY: process.env['BODY'],
      DEFAULT_ENTRY: process.env['DEFAULT_ENTRY'],
    },
    'AGAIN, BODY or DEFAULT_ENTRY is not valid',
  );
  const entries =
    input.AGAIN === 'true'
      ? [FROM_OUTSIDE]
      : readChangeLog(input.BODY, input.DEFAULT_ENTRY);
  console.log(entries.map(entry => `- ${entry}`).join('\n'));
} catch (caught) {
  if (!(caught instanceof Error)) {
    throw caught;
  }
  console.error(caught.message);
  process.exitCode = 1;
}
