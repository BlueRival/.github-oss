// Makes or extends one signed FreeBSD package repository. It needs no FreeBSD: the build made the
// new packages and their unsigned catalog there, with "pkg repo <folder>".
//
//   node freebsd-repository.mts abi <folder of the build>
//     prints the system and CPU type of the packages, such as FreeBSD:15:amd64
//   node freebsd-repository.mts sign <folder of the build> <repository> <secret RSA key>
//     adds the packages to the repository, and signs it

import { spawnSync } from 'node:child_process';
import {
  createHash,
  createPrivateKey,
  createPublicKey,
  sign,
  verify,
} from 'node:crypto';
import {
  copyFileSync,
  existsSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  writeFileSync,
} from 'node:fs';
import { join } from 'node:path';
import { zstdCompressSync, zstdDecompressSync } from 'node:zlib';
import { z } from 'zod';
import {
  abiOf,
  checkFiles,
  dataOf,
  mergeCatalogs,
  packagesiteOf,
  parseCatalog,
  tarOf,
  type Entry,
} from './freebsd-rules.mts';
import { parseWith } from './parse.mts';

const MAX_CATALOG_BYTES = 256 * 1024 * 1024;

const argumentsSchema = z.union([
  z.tuple([z.literal('abi'), z.string().min(1)]),
  z.tuple([
    z.literal('sign'),
    z.string().min(1),
    z.string().min(1),
    z.string().min(1),
  ]),
]);

const sha256 = (content: Buffer | string): string =>
  createHash('sha256').update(content).digest('hex');

// pkg signs the checksum of the file as text, and ends the signature with a zero byte.
const signed = (content: string): Buffer => Buffer.from(sha256(content));

function member(archive: string, name: string): Buffer {
  const { status, stdout, stderr } = spawnSync('tar', ['-xOf', '-', name], {
    input: zstdDecompressSync(readFileSync(archive), {
      maxOutputLength: MAX_CATALOG_BYTES,
    }),
    maxBuffer: MAX_CATALOG_BYTES,
  });
  if (status !== 0) {
    throw new Error(`${archive} has no ${name}: ${stderr.toString().trim()}`);
  }
  return stdout;
}

const catalogOf = (folder: string): readonly Entry[] =>
  parseCatalog(
    member(join(folder, 'packagesite.pkg'), 'packagesite.yaml').toString(),
  );

function sumsOf(folder: string): ReadonlyMap<string, string> {
  return new Map(
    readdirSync(join(folder, 'All')).map(name => [
      `All/${name}`,
      sha256(readFileSync(join(folder, 'All', name))),
    ]),
  );
}

// What is published was on another machine. Only what this key signed before is signed again.
function publishedOf(
  repository: string,
  key: ReturnType<typeof createPrivateKey>,
): readonly Entry[] {
  const archive = join(repository, 'packagesite.pkg');
  if (!existsSync(archive)) {
    return [];
  }
  const text = member(archive, 'packagesite.yaml').toString();
  const signature = member(archive, 'signature');
  if (
    !verify(
      'sha256',
      signed(text),
      createPublicKey(key),
      signature.subarray(0, -1),
    )
  ) {
    throw new Error(
      `The published FreeBSD catalog ${archive} is not signed with this key.`,
    );
  }
  const entries = parseCatalog(text);
  checkFiles(entries, sumsOf(repository));
  return entries;
}

function signRepository(
  built: string,
  repository: string,
  keyFile: string,
): void {
  const key = createPrivateKey(readFileSync(keyFile));
  const added = catalogOf(built);
  abiOf(added);
  checkFiles(added, sumsOf(built));
  const entries = mergeCatalogs(publishedOf(repository, key), added);
  abiOf(entries);

  mkdirSync(join(repository, 'All'), { recursive: true });
  for (const { path } of added) {
    copyFileSync(join(built, path), join(repository, path));
  }
  for (const file of ['meta', 'meta.conf'].filter(name =>
    existsSync(join(built, name)),
  )) {
    copyFileSync(join(built, file), join(repository, file));
  }
  const write = (archive: string, name: string, content: string): void => {
    const signature = Buffer.concat([
      sign('sha256', signed(content), key),
      Buffer.alloc(1),
    ]);
    writeFileSync(
      join(repository, archive),
      zstdCompressSync(
        tarOf([
          { name: 'signature', content: signature },
          { name, content: Buffer.from(content) },
        ]),
      ),
    );
  };
  write('packagesite.pkg', 'packagesite.yaml', packagesiteOf(entries));
  write('data.pkg', 'data', dataOf(entries));
  console.log(`freebsd ${abiOf(entries)}: ${String(entries.length)} packages`);
}

try {
  const input = parseWith(
    argumentsSchema,
    process.argv.slice(2),
    'Usage: freebsd-repository.mts abi <build> | sign <build> <repository> <key>',
  );
  if (input[0] === 'abi') {
    console.log(abiOf(catalogOf(input[1])));
  } else {
    signRepository(input[1], input[2], input[3]);
  }
} catch (caught) {
  if (!(caught instanceof Error)) {
    throw caught;
  }
  console.error(`::error::Not signed. ${caught.message}`);
  process.exitCode = 1;
}
