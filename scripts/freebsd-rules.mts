// The catalog of a FreeBSD package repository, as pkg reads it. No input or output here.
//
// The catalog has one line of JSON for each package. It is in packagesite.pkg as those lines, and
// in data.pkg as one JSON document. Both are tar archives that start with a signature.

import { createHash } from 'node:crypto';
import { z } from 'zod';
import { parseWith } from './parse.mts';

const BLOCK = 512;
const OCTAL = 8;
const BASE32 = 'ybndrfg8ejkmcpqxot1uwisza345h769';
const BASE32_BITS = 5n;

const lineSchema = z.object({
  name: z.string().min(1),
  version: z.string().min(1),
  abi: z.string().regex(/^FreeBSD:\d{2}:(?:amd64|aarch64)$/u),
  sum: z.string().min(1),
  // The same place under two names. No part of it leads out of the folder.
  path: z.string().regex(/^All\/[\w+~,][\w.+~,-]*\.pkg$/u),
  repopath: z.string(),
});

/** One package in the catalog. `text` is its line, which is kept as pkg wrote it. */
export interface Entry {
  readonly text: string;
  readonly abi: string;
  readonly path: string;
  readonly sum: string;
}

/**
 * The checksums that pkg may write for a package: SHA-256, without and with the number of its
 * kind, and BLAKE2 in the base32 of pkg, which newer versions write.
 */
export function checksumsOf(content: Buffer): readonly [string, ...string[]] {
  const sha256 = createHash('sha256').update(content).digest('hex');
  const blake2 = createHash('blake2b512').update(content).digest();
  // The first character holds the lowest bits of the first byte.
  let rest = BigInt(`0x${Buffer.from(blake2).reverse().toString('hex')}`);
  const length = Math.ceil((blake2.length * 8) / Number(BASE32_BITS));
  const base32 = Array.from({ length }, () => {
    const character = BASE32.charAt(Number(BigInt.asUintN(5, rest)));
    rest >>= BASE32_BITS;
    return character;
  }).join('');
  return [sha256, `1$${sha256}`, `2$${base32}`];
}

export function parseCatalog(text: string): readonly Entry[] {
  return text
    .split('\n')
    .filter(line => line !== '')
    .map(line => {
      const { abi, path, repopath, sum } = parseWith(
        lineSchema,
        JSON.parse(line),
        'A line of the FreeBSD catalog is not valid',
      );
      if (path !== repopath) {
        throw new Error(
          `The FreeBSD catalog names two places for one package: ${path} and ${repopath}`,
        );
      }
      return { text: line, abi, path, sum };
    });
}

/** The one system and CPU type that every package of a catalog is for. */
export function abiOf(entries: readonly Entry[]): string {
  const [abi, ...others] = new Set(entries.map(entry => entry.abi));
  if (abi === undefined || others.length > 0) {
    throw new Error(
      `A FreeBSD catalog holds the packages of one system, and this one has ${abi === undefined ? 'none' : [abi, ...others].join(' and ')}.`,
    );
  }
  return abi;
}

/**
 * Throws unless the files are exactly the packages of the catalog. `sums` has the checksums of
 * each file by path. The entries come back with the first of them, so that two catalogs with
 * different kinds of checksums can be compared.
 */
export function checkFiles(
  entries: readonly Entry[],
  sums: ReadonlyMap<string, readonly [string, ...string[]]>,
): readonly Entry[] {
  const listed = new Set(entries.map(({ path }) => path));
  const wrong = [
    ...entries
      .filter(({ path, sum }) => sums.get(path)?.includes(sum) !== true)
      .map(({ path }) => path),
    ...[...sums.keys()].filter(path => !listed.has(path)),
  ];
  if (wrong.length > 0) {
    throw new Error(
      `These FreeBSD packages are not the ones of their catalog: ${wrong.join(', ')}`,
    );
  }
  return entries.map(entry => ({
    ...entry,
    sum: sums.get(entry.path)?.[0] ?? entry.sum,
  }));
}

/** The published packages and the new ones. A published package keeps its line. */
export function mergeCatalogs(
  published: readonly Entry[],
  added: readonly Entry[],
): readonly Entry[] {
  const known = new Map(published.map(entry => [entry.path, entry.sum]));
  const changed = added.find(
    ({ path, sum }) => known.has(path) && known.get(path) !== sum,
  );
  if (changed !== undefined) {
    throw new Error(
      `${changed.path} is published already, with other content.`,
    );
  }
  return [...published, ...added.filter(({ path }) => !known.has(path))];
}

/** What packagesite.pkg holds. */
export const packagesiteOf = (entries: readonly Entry[]): string =>
  entries.map(({ text }) => `${text}\n`).join('');

/** What data.pkg holds, in the order that pkg writes it. */
export const dataOf = (entries: readonly Entry[]): string =>
  `{"groups":[],"expired_packages":[],"packages":[${entries.map(({ text }) => text).join(',')}]}`;

interface Member {
  readonly name: string;
  readonly content: Buffer;
}

function tarHeader({ name, content }: Member): Buffer {
  const header = Buffer.alloc(BLOCK);
  const number = (value: number, width: number): string =>
    `${value.toString(OCTAL).padStart(width - 1, '0')}\0`;
  header.write(name, 0);
  header.write(number(0o644, 8), 100);
  // Owner and group 0, and no time, so the same content always gives the same file.
  header.write(number(0, 8), 108);
  header.write(number(0, 8), 116);
  header.write(number(content.length, 12), 124);
  header.write(number(0, 12), 136);
  header.write(' '.repeat(8), 148);
  header.write('0', 156);
  header.write('ustar\x0000', 257);
  header.write('root', 265);
  header.write('wheel', 297);
  const sum = header.reduce((total, byte) => total + byte, 0);
  header.write(`${sum.toString(OCTAL).padStart(6, '0')}\0 `, 148);
  return header;
}

/** A tar archive of the members, in this order: pkg wants the signature first. */
export function tarOf(members: readonly Member[]): Buffer {
  return Buffer.concat([
    ...members.flatMap(member => [
      tarHeader(member),
      member.content,
      Buffer.alloc((BLOCK - (member.content.length % BLOCK)) % BLOCK),
    ]),
    Buffer.alloc(2 * BLOCK),
  ]);
}
