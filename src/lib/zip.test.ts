import {describe, expect, it} from 'vitest';

import {buildZip, readZip} from '@/lib/zip';

describe('zip round-trip', () => {
  it('packs and reads back STORED entries', async () => {
    const coord = new Uint8Array([1, 2, 3, 4]);
    const color = new Uint8Array([9, 8, 7]);
    const zip = buildZip([
      {name: 'coord.npy', data: coord},
      {name: 'color.npy', data: color},
    ]);
    const entries = await readZip(zip);
    expect(entries.map(e => e.name).sort()).toEqual(['color.npy', 'coord.npy']);
    const back = new Map(entries.map(e => [e.name, e.data]));
    expect(Array.from(back.get('coord.npy')!)).toEqual([1, 2, 3, 4]);
    expect(Array.from(back.get('color.npy')!)).toEqual([9, 8, 7]);
  });

  it('rejects non-zip input', async () => {
    await expect(readZip(new Uint8Array([0, 1, 2, 3]))).rejects.toThrow();
  });
});
