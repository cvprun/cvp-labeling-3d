import {describe, expect, it} from 'vitest';

import {isPointCloudFile, pointCloudMimeOf} from '~/intake/pointcloud';

describe('isPointCloudFile', () => {
  it.each([
    'scan.ply',
    'scan.PCD',
    'tile.las',
    'tile.laz',
    'coord.npy',
    'cloud.txt',
    'cloud.xyz',
    'cloud.csv',
    'sheet.slk',
  ])('takes %s', name => {
    expect(isPointCloudFile(name)).toBe(true);
  });

  it.each(['photo.png', 'clip.mp4', 'cvp.json', 'scan.e57', 'README', '.ply'])(
    'skips %s',
    name => {
      expect(isPointCloudFile(name)).toBe(false);
    }
  );
});

describe('pointCloudMimeOf', () => {
  it('keeps the browser type and falls back to octet-stream', () => {
    expect(pointCloudMimeOf(new File(['x'], 'a.csv', {type: 'text/csv'}))).toBe(
      'text/csv'
    );
    expect(pointCloudMimeOf(new File(['x'], 'a.ply'))).toBe('application/octet-stream');
  });
});
