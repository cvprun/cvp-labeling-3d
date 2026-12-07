import {describe, expect, it} from 'vitest';

import {naturalCompare, readZipEntry, readZipIndex, ZipError} from '~/intake/zip-index';
import {zipFile} from '~/test/make-zip';

const ENTRIES = [
  {name: 'seq/', data: ''},
  {name: 'seq/000.xyz', data: '0 0 0\n'},
  {name: 'seq/001.xyz', data: '1 1 1\n2 2 2\n'.repeat(50)},
];

async function kindOf(promise: Promise<unknown>) {
  try {
    await promise;
    return null;
  } catch (error) {
    return error instanceof ZipError ? error.kind : 'other';
  }
}

describe('readZipIndex', () => {
  it('lists stored entries without folders and reads them back', async () => {
    const zip = zipFile('a.zip', ENTRIES);
    const entries = await readZipIndex(zip);
    expect(entries.map(e => [e.name, e.method, e.size])).toEqual([
      ['seq/000.xyz', 0, 6],
      ['seq/001.xyz', 0, 600],
    ]);
    expect(await (await readZipEntry(zip, entries[1])).text()).toBe(ENTRIES[2].data);
  });

  it('inflates deflated entries', async () => {
    const zip = zipFile('a.zip', ENTRIES, {deflate: true});
    const entries = await readZipIndex(zip);
    expect(entries[1].method).toBe(8);
    expect(entries[1].compressedSize).toBeLessThan(entries[1].size);
    expect(await (await readZipEntry(zip, entries[1])).text()).toBe(ENTRIES[2].data);
    expect(await (await readZipEntry(zip, entries[0])).text()).toBe(ENTRIES[1].data);
  });

  it('refuses broken files, ZIP64 and encrypted entries', async () => {
    expect(await kindOf(readZipIndex(new File(['not a zip at all'], 'x.zip')))).toBe(
      'notZip'
    );
    expect(await kindOf(readZipIndex(new File([], 'x.zip')))).toBe('notZip');
    expect(await kindOf(readZipIndex(zipFile('a.zip', ENTRIES, {zip64: true})))).toBe(
      'zip64'
    );
    expect(
      await kindOf(readZipIndex(zipFile('a.zip', ENTRIES, {encrypted: true})))
    ).toBe('encrypted');
  });
});

describe('naturalCompare', () => {
  it('orders numbers by value', () => {
    expect(['10.pcd', '2.pcd', '1.pcd'].sort(naturalCompare)).toEqual([
      '1.pcd',
      '2.pcd',
      '10.pcd',
    ]);
  });
});
