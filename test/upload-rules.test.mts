import { describe, expect, it } from 'vitest';
import { partOf, uploadPlan } from '../scripts/upload-rules.mts';

const NO_PAGES: ReadonlySet<string> = new Set();

describe('partOf', () => {
  it.each([
    ['server/apt/dists/stable/InRelease', 'entry'],
    ['server/apt/dists/stable/main/binary-amd64/Packages.gz', 'entry'],
    ['server/apt/dists/stable/main/binary-amd64/by-hash/SHA256/ab12', 'index'],
    ['server/apt/pool/s/server/server_1.0_amd64.deb', 'content'],
    ['server/rpm/x86_64/repodata/repomd.xml', 'entry'],
    ['server/rpm/x86_64/repodata/repomd.xml.asc', 'entry'],
    ['server/rpm/x86_64/repodata/ab12-primary.xml.gz', 'index'],
    ['server/rpm/x86_64/server-1.0-1.x86_64.rpm', 'content'],
    ['server/alpine/x86_64/APKINDEX.tar.gz', 'entry'],
    ['server/alpine/x86_64/server-1.0-r0.apk', 'content'],
    ['server/freebsd/FreeBSD:15:amd64/meta.conf', 'entry'],
    ['server/freebsd/FreeBSD:15:amd64/packagesite.pkg', 'entry'],
    ['server/freebsd/FreeBSD:15:amd64/data.pkg', 'entry'],
    ['server/freebsd/FreeBSD:15:amd64/All/server-1.0.pkg', 'content'],
  ])('%s is part of the %s files', (path, part) => {
    expect(partOf(path)).toBe(part);
  });
});

describe('uploadPlan', () => {
  it('sends new packages first, then new indexes, and everything last', () => {
    const published = new Map([
      ['apk/x86_64/a-1.apk', 'a1'],
      ['apk/x86_64/APKINDEX.tar.gz', 'old'],
    ]);
    const release = new Map([
      ['apk/x86_64/a-1.apk', 'a1'],
      ['apk/x86_64/a-2.apk', 'a2'],
      ['apk/x86_64/APKINDEX.tar.gz', 'new'],
      ['rpm/x86_64/repodata/22-primary.xml.gz', 'p2'],
      ['rpm/x86_64/repodata/repomd.xml', 'r2'],
    ]);

    expect(uploadPlan(published, release, '', NO_PAGES)).toStrictEqual({
      packages: ['apk/x86_64/a-2.apk'],
      indexes: ['rpm/x86_64/repodata/22-primary.xml.gz'],
      all: [...release.keys()],
      kept: [],
    });
  });

  it('keeps the indexes of the last release, and lets those of older ones go', () => {
    const published = new Map([
      ['rpm/x86_64/repodata/00-primary.xml.gz', 'p0'],
      ['rpm/x86_64/repodata/11-primary.xml.gz', 'p1'],
      ['rpm/x86_64/repodata/repomd.xml', 'r1'],
    ]);
    const release = new Map([
      ['rpm/x86_64/repodata/22-primary.xml.gz', 'p2'],
      ['rpm/x86_64/repodata/repomd.xml', 'r2'],
    ]);

    const { kept } = uploadPlan(
      published,
      release,
      '<location href="repodata/11-primary.xml.gz"/>',
      NO_PAGES,
    );

    expect(kept).toStrictEqual(['rpm/x86_64/repodata/11-primary.xml.gz']);
  });

  it('refuses to delete or to change a published package, and names each', () => {
    const published = new Map([
      ['pool/a_1.deb', 'a1'],
      ['pool/b_1.deb', 'b1'],
      ['pool/c_1.deb', 'c1'],
    ]);
    const release = new Map([
      ['pool/b_1.deb', 'other'],
      ['pool/c_1.deb', 'c1'],
    ]);

    expect(() => uploadPlan(published, release, '', NO_PAGES)).toThrow(
      'Nothing was sent. A published package is never deleted or changed.\n' +
        '  deleted: pool/a_1.deb\n' +
        '  changed: pool/b_1.deb',
    );
  });

  it('lets a page change, and sends it with the last files', () => {
    const plan = uploadPlan(
      new Map([['setup.sh', 'one']]),
      new Map([
        ['setup.sh', 'two'],
        ['index.html', 'new'],
      ]),
      '',
      new Set(['setup.sh', 'index.html']),
    );

    expect(plan).toStrictEqual({
      packages: [],
      indexes: [],
      all: ['setup.sh', 'index.html'],
      kept: [],
    });
  });
});
