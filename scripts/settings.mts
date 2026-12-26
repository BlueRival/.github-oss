// Reads .github/pipeline.json on stdin and prints what the workflow needs from it, one
// name=value a line, in the form of GITHUB_OUTPUT. Lists are JSON. PARTIAL is true for a draft
// pull request.

import { readFileSync } from 'node:fs';
import { parseSettings, planOf } from './settings-rules.mts';

try {
  const settings = parseSettings(JSON.parse(readFileSync(0, 'utf8')));
  const plan = planOf(settings, process.env['PARTIAL'] === 'true');
  // The jobs that this project does not have. The result of the stage lets only these be
  // skipped.
  const leftOut = [
    ...(settings.build === undefined ? ['build'] : []),
    ...(settings.packages === undefined ? ['repositories'] : []),
    ...(plan.real.length === 0 ? ['real'] : []),
  ];
  const outputs = {
    version_file: settings.version,
    release_on: settings.releaseOn,
    setup: settings.setup ?? 'true',
    check: settings.check,
    test: plan.test,
    coverage: settings.coverage ?? '',
    build: settings.build?.run ?? '',
    files: settings.build?.files ?? '',
    packages: settings.packages ?? '',
    real: plan.real,
    left_out: leftOut,
    publish: settings.publish,
    codeql: ['actions', ...settings.codeql],
    outside: settings.outside,
    minutes: settings.testTimeMinutes ?? '',
    release_minutes: settings.releaseTimeMinutes ?? '',
    nightly: settings.nightly,
    tell: settings.tell,
    openpgp: settings.checksums?.openpgp ?? '',
    approved_updates: settings.approvedUpdates,
  };
  // Everything is checked before the first line is printed.
  const lines = Object.entries(outputs).map(([name, value]) => {
    const text =
      typeof value === 'object' ? JSON.stringify(value) : String(value);
    if (/[\r\n]/u.test(text)) {
      throw new Error(
        `.github/pipeline.json is not valid:\n  ${name}: must be one line`,
      );
    }
    return `${name}=${text}`;
  });
  console.log(lines.join('\n'));
} catch (caught) {
  if (!(caught instanceof Error)) {
    throw caught;
  }
  console.error(caught.message);
  process.exitCode = 1;
}
