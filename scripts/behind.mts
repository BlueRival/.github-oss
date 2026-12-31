// Prints the versions that have a tag and that npm still has to show, one per line
// (next-release-rules.mts). TAGS holds the version tags of the repository, one per line, and
// PUBLISHED the versions on npm, as a JSON list.

import { z } from 'zod';
import { behind } from './next-release-rules.mts';
import { parseWith } from './parse.mts';

const MAX_LIST_LENGTH = 1_000_000;

const environmentSchema = z.object({
  TAGS: z.string().max(MAX_LIST_LENGTH),
  PUBLISHED: z.string().max(MAX_LIST_LENGTH),
});

try {
  const input = parseWith(
    environmentSchema,
    // Only these variables, read by name: the rest of the environment may hold secrets.
    { TAGS: process.env['TAGS'], PUBLISHED: process.env['PUBLISHED'] },
    'TAGS or PUBLISHED is not valid',
  );
  const tagged = input.TAGS.split('\n')
    .filter(tag => tag.startsWith('v'))
    .map(tag => tag.slice(1));
  const published = parseWith(
    z.array(z.string()),
    JSON.parse(input.PUBLISHED),
    'PUBLISHED is not a list of versions',
  );
  for (const version of behind(tagged, published)) {
    console.log(version);
  }
} catch (caught) {
  if (!(caught instanceof Error)) {
    throw caught;
  }
  console.error(caught.message);
  process.exitCode = 1;
}
