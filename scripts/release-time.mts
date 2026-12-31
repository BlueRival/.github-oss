// Writes how long a release took, from the merge of its pull request to its version on npm, into
// the summary of the run, and a warning or a notice with the limit MINUTES, from
// .github/pipeline.json. MERGED is the time of the merge commit, and PUBLISHED the time at
// which npm accepted the package. See ratchet.mts.

import { appendFileSync } from 'node:fs';
import { z } from 'zod';
import { parseWith } from './parse.mts';
import { ratchetReport } from './ratchet.mts';

const MAX_TEXT = 1000;

const environmentSchema = z.object({
  MERGED: z.iso.datetime(),
  PUBLISHED: z.iso.datetime(),
  MINUTES: z.coerce.number().int().min(1),
  GITHUB_STEP_SUMMARY: z.string().max(MAX_TEXT).optional(),
});

try {
  const input = parseWith(
    environmentSchema,
    // Only these variables, read by name: the rest of the environment may hold secrets.
    {
      MERGED: process.env['MERGED'],
      PUBLISHED: process.env['PUBLISHED'],
      MINUTES: process.env['MINUTES'],
      GITHUB_STEP_SUMMARY: process.env['GITHUB_STEP_SUMMARY'],
    },
    'MERGED, PUBLISHED or MINUTES is not valid',
  );
  const seconds =
    (Date.parse(input.PUBLISHED) - Date.parse(input.MERGED)) / 1000;
  const report = ratchetReport(
    'The release, from the merge to npm,',
    seconds,
    input.MINUTES,
  );
  console.log(`::${report.level}::${report.text}`);
  if (input.GITHUB_STEP_SUMMARY !== undefined) {
    appendFileSync(
      input.GITHUB_STEP_SUMMARY,
      ['### Release time', '', report.text, ''].join('\n'),
    );
  }
} catch (caught) {
  if (!(caught instanceof Error)) {
    throw caught;
  }
  console.error(caught.message);
  process.exitCode = 1;
}
