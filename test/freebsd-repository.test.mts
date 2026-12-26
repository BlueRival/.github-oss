import { spawnSync } from 'node:child_process';
import { createHash, generateKeyPairSync } from 'node:crypto';
import {
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { zstdDecompressSync } from 'node:zlib';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { z } from 'zod';
import {
  abiOf,
  checkFiles,
  checksumsOf,
  mergeCatalogs,
  parseCatalog,
} from '../scripts/freebsd-rules.mts';
import { lineOf, writeFreebsdBuild } from './freebsd-build.mts';

// The real pkg installs from such a repository in test/freebsd-repository.sh, on FreeBSD.

const SCRIPT = fileURLToPath(
  new URL('../scripts/freebsd-repository.mts', import.meta.url),
);
const ABI = 'FreeBSD:15:amd64';

describe('the rules of a catalog', () => {
  const [one, two] = [lineOf(ABI, '1.0', 'one'), lineOf(ABI, '1.1', 'two')];

  it('keeps each line as pkg wrote it', () => {
    const spaced = `{ ${one.slice(1)}`;

    expect(parseCatalog(`${spaced}\n`).map(({ text }) => text)).toStrictEqual([
      spaced,
    ]);
  });

  it.each([
    ['a path that leads out of the folder', 'All/../../sample.pkg'],
    ['a hidden file', 'All/.sample.pkg'],
    ['another folder', 'Latest/sample.pkg'],
  ])('refuses %s', (_, path) => {
    expect(() =>
      parseCatalog(one.replaceAll('All/sample-1.0.pkg', path)),
    ).toThrow('path');
  });

  it('refuses a line that names two places', () => {
    expect(() =>
      parseCatalog(one.replace('"repopath":"All/', '"repopath":"All/x')),
    ).toThrow('two places');
  });

  it('refuses the packages of two systems, or none, in one catalog', () => {
    const other = lineOf('FreeBSD:14:amd64', '1.0', 'one');

    expect(() => abiOf(parseCatalog(`${one}\n${other}`))).toThrow(
      'FreeBSD:15:amd64 and FreeBSD:14:amd64',
    );
    expect(() => abiOf([])).toThrow('none');
  });

  it('adds new packages after the published ones, and never changes one', () => {
    const published = parseCatalog(one);

    expect(
      mergeCatalogs(published, parseCatalog(`${one}\n${two}`)),
    ).toStrictEqual(parseCatalog(`${one}\n${two}`));
    expect(() =>
      mergeCatalogs(published, parseCatalog(lineOf(ABI, '1.0', 'other'))),
    ).toThrow('All/sample-1.0.pkg is published already, with other content.');
  });

  // The expected values are from the tests of pkg itself, tests/lib/checksum.c.
  it('makes the checksums that pkg makes', () => {
    const sha256 =
      '7d865e959b2466918c9863afca942d0fb89d7c9ac0c99bafc3749504ded97730';

    expect(checksumsOf(Buffer.from('bar\n'))).toStrictEqual([
      sha256,
      `1$${sha256}`,
      '2$gf8mcrnmm6p6hg6wa9xkfb98zo8g6nxu8z4q7s93boz8hzf5ogrsr4qgpsb7utd6speio3op18ocyrsa9ms8jj15byttiq7ofbih8gn',
    ]);
  });

  it('knows a package again when its catalog has the other kind of checksum', () => {
    const sums = checksumsOf(Buffer.from('one'));
    const files = new Map([['All/sample-1.0.pkg', sums]]);
    const [older, newer] = [sums[0], sums[2] ?? ''].map(sum =>
      checkFiles(
        parseCatalog(one.replace(/"sum":"\w+"/u, () => `"sum":"${sum}"`)),
        files,
      ),
    );

    expect(mergeCatalogs(older ?? [], newer ?? [])).toStrictEqual(older);
    expect(older).toHaveLength(1);
  });

  it('names a file that is missing, changed or in no catalog', () => {
    const sums = new Map<string, [string]>([
      ['All/sample-1.0.pkg', ['other']],
      ['All/extra.pkg', ['x']],
    ]);

    expect(() => {
      checkFiles(parseCatalog(`${one}\n${two}`), sums);
    }).toThrow('All/sample-1.0.pkg, All/sample-1.1.pkg, All/extra.pkg');
  });
});

describe('freebsd-repository.mts', () => {
  let work = '';
  let repository = '';

  beforeEach(() => {
    work = mkdtempSync(join(tmpdir(), 'freebsd-repository-'));
    repository = join(work, 'repository');
    mkdirSync(repository);
    for (const name of ['ours', 'other']) {
      const { privateKey, publicKey } = generateKeyPairSync('rsa', {
        modulusLength: 3072,
        privateKeyEncoding: { type: 'pkcs8', format: 'pem' },
        publicKeyEncoding: { type: 'spki', format: 'pem' },
      });
      writeFileSync(join(work, name), privateKey);
      writeFileSync(join(work, `${name}.pub`), publicKey);
    }
  });
  afterEach(() => {
    rmSync(work, { recursive: true, force: true });
  });

  function release(
    versions: readonly string[],
    key = 'ours',
    content?: string,
  ) {
    const built = mkdtempSync(join(work, 'built-'));
    writeFreebsdBuild(built, ABI, versions, content);
    const { status, stdout, stderr } = spawnSync(
      process.execPath,
      [SCRIPT, 'sign', built, repository, join(work, key)],
      { encoding: 'utf8' },
    );
    return { status, stdout, stderr };
  }

  // Reads the archive with tar, and checks its signature with openssl: other programs than the
  // ones that made them.
  function open(archive: string, name: string): string {
    const input = zstdDecompressSync(readFileSync(join(repository, archive)));
    const read = (member: string): Buffer =>
      spawnSync('tar', ['-xOf', '-', member], { input }).stdout;
    const names = spawnSync('tar', ['-tf', '-'], { input }).stdout.toString();
    expect(names).toBe(`signature\n${name}\n`);
    const content = read(name);
    writeFileSync(
      join(work, 'text'),
      createHash('sha256').update(content).digest('hex'),
    );
    const signature = read('signature');
    expect(signature.at(-1)).toBe(0);
    writeFileSync(join(work, 'signature'), signature.subarray(0, -1));
    const { stdout } = spawnSync(
      'openssl',
      [
        ...['dgst', '-sha256', '-verify', join(work, 'ours.pub')],
        ...['-signature', join(work, 'signature'), join(work, 'text')],
      ],
      { encoding: 'utf8' },
    );
    expect(stdout).toBe('Verified OK\n');
    return content.toString();
  }

  it('signs both archives of the catalog, with every version in them', () => {
    expect(release(['1.0']).status).toBe(0);
    const next = release(['1.1']);

    expect(next).toStrictEqual({
      status: 0,
      stdout: `freebsd ${ABI}: 2 packages\n`,
      stderr: '',
    });
    const lines = [lineOf(ABI, '1.0', '1.0'), lineOf(ABI, '1.1', '1.1')];
    expect(open('packagesite.pkg', 'packagesite.yaml')).toBe(
      `${lines.join('\n')}\n`,
    );
    const data = z
      .strictObject({
        groups: z.tuple([]),
        expired_packages: z.tuple([]),
        packages: z.array(z.looseObject({})),
      })
      .parse(JSON.parse(open('data.pkg', 'data')));
    expect(data.packages).toHaveLength(2);
  });

  it('refuses a published catalog that another key signed', () => {
    expect(release(['1.0'], 'other').status).toBe(0);

    const next = release(['1.1']);

    expect(next.status).toBe(1);
    expect(next.stderr).toContain('is not signed with this key');
  });

  it('refuses a published package that changed on the server', () => {
    expect(release(['1.0']).status).toBe(0);
    writeFileSync(join(repository, 'All/sample-1.0.pkg'), 'changed');

    const next = release(['1.1']);

    expect(next.status).toBe(1);
    expect(next.stderr).toContain('not the ones of their catalog');
  });

  it('refuses to change a published version', () => {
    expect(release(['1.0']).status).toBe(0);

    const next = release(['1.0'], 'ours', 'changed');

    expect(next.status).toBe(1);
    expect(next.stderr).toContain('published already, with other content');
  });
});
