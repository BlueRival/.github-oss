// Prints what comes after a release is on npm (next-release-rules.mts): "start: <version>" for the
// release that waited for this one, "wait: <version>" when none did and npm still has to get
// another version, or "done" when npm has them all. VERSION is the version that was published,
// TAGS the version tags of the repository, one per line, and PUBLISHED the versions on npm, as
// `npm view <package> versions --json` prints them.

import { z } from 'zod';
import { behind, unpublishedSuccessor } from './next-release-rules.mts';
import { parseWith } from './parse.mts';

const MAX_VERSION_LENGTH = 100;
const MAX_LIST_LENGTH = 1_000_000;

const environmentSchema = z.object({
  VERSION: z.string().max(MAX_VERSION_LENGTH),
  TAGS: z.string().max(MAX_LIST_LENGTH),
  PUBLISHED: z.string().max(MAX_LIST_LENGTH),
});

try {
  const input = parseWith(
    environmentSchema,
    // Only these variables, read by name: the rest of the environment may hold secrets.
    {
      VERSION: process.env['VERSION'],
      TAGS: process.env['TAGS'],
      PUBLISHED: process.env['PUBLISHED'],
    },
    'VERSION, TAGS or PUBLISHED is not valid',
  );
  const tagged = input.TAGS.split('\n')
    .filter(tag => tag.startsWith('v'))
    .map(tag => tag.slice(1));
  // npm gives one version as text, not as a list.
  const listed = parseWith(
    z.union([z.array(z.string()), z.string().transform(one => [one])]),
    JSON.parse(input.PUBLISHED),
    'PUBLISHED is not a list of versions',
  );
  const published = [...listed, input.VERSION];
  const next = unpublishedSuccessor(input.VERSION, tagged, published);
  const [other] = behind(tagged, published);
  if (next !== undefined) {
    console.log(`start: ${next}`);
  } else {
    console.log(other === undefined ? 'done' : `wait: ${other}`);
  }
} catch (caught) {
  if (!(caught instanceof Error)) {
    throw caught;
  }
  console.error(caught.message);
  process.exitCode = 1;
}
