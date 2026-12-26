// What the build of a project gives for FreeBSD: packages, and the unsigned catalog of "pkg repo".

import { createHash } from 'node:crypto';
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { zstdCompressSync } from 'node:zlib';
import {
  packagesiteOf,
  parseCatalog,
  tarOf,
} from '../scripts/freebsd-rules.mts';

/** The line of the package "sample" in the catalog. */
export function lineOf(abi: string, version: string, content: string): string {
  const path = `All/sample-${version}.pkg`;
  return JSON.stringify({
    name: 'sample',
    version,
    abi,
    sum: createHash('sha256').update(content).digest('hex'),
    path,
    repopath: path,
  });
}

/** Writes the packages of the versions. The content of each is its version, or `content`. */
export function writeFreebsdBuild(
  folder: string,
  abi: string,
  versions: readonly string[],
  content?: string,
): void {
  mkdirSync(join(folder, 'All'), { recursive: true });
  const lines = versions.map(version => {
    const text = content ?? version;
    writeFileSync(join(folder, `All/sample-${version}.pkg`), text);
    return lineOf(abi, version, text);
  });
  const catalog = packagesiteOf(parseCatalog(lines.join('\n')));
  writeFileSync(
    join(folder, 'packagesite.pkg'),
    zstdCompressSync(
      tarOf([{ name: 'packagesite.yaml', content: Buffer.from(catalog) }]),
    ),
  );
  writeFileSync(join(folder, 'meta.conf'), 'version = 2;\n');
}
