// Prints the configuration of CodeQL as one line of JSON, which is also YAML, or an empty line
// when nothing is left out. Reads .github/pipeline.json of the target branch on stdin. When
// that cannot be read, everything is scanned: a mistake never makes the scan smaller. Says on
// stderr what is left out and why.
// https://docs.github.com/en/code-security/reference/code-scanning/workflow-configuration-options

import { readFileSync } from 'node:fs';
import { parseSettings, type Settings } from './settings-rules.mts';

function foldersOf(text: string): Settings['unscanned'] {
  try {
    return parseSettings(JSON.parse(text)).unscanned;
  } catch (caught) {
    if (!(caught instanceof Error)) {
      throw caught;
    }
    console.error(
      `Everything is scanned: the settings of the target branch cannot be read. ${caught.message}`,
    );
    return [];
  }
}

const folders = foldersOf(readFileSync(0, 'utf8'));
for (const { folder, reason } of folders) {
  console.error(`Not scanned: ${folder} (${reason})`);
}
console.log(
  folders.length === 0
    ? ''
    : JSON.stringify({
        'paths-ignore': folders.map(({ folder }) => `${folder}**`),
      }),
);
