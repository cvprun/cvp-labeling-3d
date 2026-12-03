import {describe, expect, it} from 'vitest';

import {editableGeometries} from '@/lib/class-geometry';
import type {ClassGeometryType} from '@/types/dataset';

const POINT_CLOUD: ClassGeometryType[] = [
  'any',
  'cuboid',
  'point_segmentation',
  'polyline_3d',
  'polygon_3d',
  'point_3d',
  'keypoints_3d',
];

describe('editableGeometries', () => {
  it('keeps the current geometry only while usage is unknown', () => {
    expect(editableGeometries('any', undefined, POINT_CLOUD)).toEqual(['any']);
    expect(editableGeometries('any', null, POINT_CLOUD)).toEqual(['any']);
  });

  it('opens every non-keypoint geometry for a class without annotations', () => {
    expect(editableGeometries('any', {}, POINT_CLOUD)).toEqual([
      'any',
      'cuboid',
      'point_segmentation',
      'polyline_3d',
      'polygon_3d',
      'point_3d',
    ]);
  });

  it('narrows only to the geometry every annotation already uses', () => {
    expect(editableGeometries('any', {cuboid: 794}, POINT_CLOUD)).toEqual([
      'any',
      'cuboid',
    ]);
  });

  it('ignores geometries counted as zero', () => {
    expect(editableGeometries('any', {cuboid: 3, point_3d: 0}, POINT_CLOUD)).toEqual([
      'any',
      'cuboid',
    ]);
  });

  it('allows only widening when annotations mix geometries', () => {
    expect(editableGeometries('cuboid', {cuboid: 2, point_3d: 1}, POINT_CLOUD)).toEqual(
      ['any', 'cuboid']
    );
    expect(editableGeometries('any', {cuboid: 2, point_3d: 1}, POINT_CLOUD)).toEqual([
      'any',
    ]);
  });

  it('locks keypoint classes', () => {
    expect(editableGeometries('keypoints_3d', {}, POINT_CLOUD)).toEqual([
      'keypoints_3d',
    ]);
  });

  it('keeps the current geometry even when the allowed list lacks it', () => {
    expect(editableGeometries('polygon_3d', {}, ['any', 'cuboid'])).toEqual([
      'polygon_3d',
      'any',
      'cuboid',
    ]);
  });
});
