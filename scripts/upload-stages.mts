// Lays out the folders that upload-packages.sh sends one after another.
//
//   node upload-stages.mts <published> <release> <stages>
//
// `published` is a copy of what is there now, and `release` everything that must be there after.
// Makes <stages>/1 with the packages, 2 with the index files too, and 3 with everything. Each is
// whole, so sending it needs no pattern, and only the last one deletes. Environment: PAGES, the
// files that belong to no repository and may change, one a line.

import { createHash } from 'node:crypto';
import {
  chmodSync,
  copyFileSync,
  mkdirSync,
  readdirSync,
  readFileSync,
} from 'node:fs';
import { dirname, join, relative, sep } from 'node:path';
import { z } from 'zod';
import { parseWith } from './parse.mts';
import { partOf, uploadPlan, type Files } from './upload-rules.mts';

const FILE_MODE = 0o644;

const argumentsSchema = z.tuple([
  z.string().min(1),
  z.string().min(1),
  z.string().min(1),
]);

function filesOf(folder: string): Files {
  const files = readdirSync(folder, { recursive: true, withFileTypes: true })
    .filter(entry => !entry.isDirectory())
    .map(entry => {
      const path = join(entry.parentPath, entry.name);
      const name = relative(folder, path).split(sep).join('/');
      if (!entry.isFile()) {
        throw new Error(`Nothing was sent. ${name} is not a plain file.`);
      }
      return [
        name,
        createHash('sha256').update(readFileSync(path)).digest('hex'),
      ] as const;
    });
  return new Map(files);
}

function copy(names: readonly string[], from: string, to: string): void {
  for (const name of names) {
    const target = join(to, name);
    mkdirSync(dirname(target), { recursive: true });
    copyFileSync(join(from, name), target);
    chmodSync(target, FILE_MODE);
  }
}

try {
  const [publishedFolder, releaseFolder, stages] = parseWith(
    argumentsSchema,
    process.argv.slice(2),
    'Usage: upload-stages.mts <published> <release> <stages>',
  );
  const published = filesOf(publishedFolder);
  const named = [...published.keys()]
    .filter(path => partOf(path) === 'entry')
    .map(path => readFileSync(join(publishedFolder, path), 'latin1'))
    .join('\n');
  const pages = new Set(
    (process.env['PAGES'] ?? '').split('\n').filter(page => page !== ''),
  );
  const plan = uploadPlan(published, filesOf(releaseFolder), named, pages);
  const [first, second, last] = ['1', '2', '3'].map(stage =>
    join(stages, stage),
  );
  if (first === undefined || second === undefined || last === undefined) {
    throw new Error('There are three stages.');
  }
  for (const stage of [first, second, last]) {
    mkdirSync(stage, { recursive: true });
  }
  copy(plan.packages, releaseFolder, first);
  copy(plan.indexes, releaseFolder, second);
  copy(plan.all, releaseFolder, last);
  copy(plan.kept, publishedFolder, last);
  console.log(
    `${String(plan.packages.length)} new packages, ${String(plan.indexes.length)} new index files`,
  );
} catch (caught) {
  if (!(caught instanceof Error)) {
    throw caught;
  }
  console.error(`::error::${caught.message.replaceAll('\n', '%0A')}`);
  process.exitCode = 1;
}
