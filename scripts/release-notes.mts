// Prints the notes of a GitHub release: the entries that CHANGELOG.md, in the folder the command
// runs in, lists for VERSION. Fails when there are none.

import { readFileSync } from 'node:fs';
import { releaseNotes } from './release-rules.mts';

try {
  // Only this variable, read by name: the rest of the environment may hold secrets.
  const version = process.env['VERSION'] ?? '';
  console.log(releaseNotes(readFileSync('CHANGELOG.md', 'utf8'), version));
} catch (caught) {
  if (!(caught instanceof Error)) {
    throw caught;
  }
  console.error(caught.message);
  process.exitCode = 1;
}
