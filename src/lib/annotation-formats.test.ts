import {describe, expect, it} from 'vitest';

import {buildFormatPreview} from '@/lib/annotation-formats';
import type {ReplaceAnnotationsItem} from '@/types/annotation';
import type {ClassDef, Sample} from '@/types/dataset';

const sample: Pick<Sample, 'name' | 'sample_type' | 'dataset_id' | 'width' | 'height'> =
  {
    name: 'scan.ply',
    sample_type: 'point_cloud',
    dataset_id: 'd1',
    width: null,
    height: null,
  };

const classes: Pick<ClassDef, 'id' | 'name' | 'color' | 'geometry_type'>[] = [
  {id: 'c1', name: 'car', color: '#f00', geometry_type: 'cuboid'},
];

describe('buildFormatPreview', () => {
  it('CVP 파일 이름과 클래스 이름을 채운 항목을 만든다', () => {
    const items: ReplaceAnnotationsItem[] = [
      {
        classId: 'c1',
        geometryType: 'cuboid',
        geometry: {position: [0, 0, 0], dimensions: [1, 1, 1], rotation: [0, 0, 0]},
      },
    ];
    const preview = buildFormatPreview(sample, classes, items);

    expect(preview.downloadName).toBe('scan.cvp.json');
    const parsed = JSON.parse(preview.content) as {
      sample: {type: string};
      annotations: Array<{class_name: string; geometry_type: string}>;
    };
    expect(parsed.sample.type).toBe('point_cloud');
    expect(parsed.annotations).toEqual([
      expect.objectContaining({class_name: 'car', geometry_type: 'cuboid'}),
    ]);
  });

  it('편집기가 고치지 않는 행도 받은 그대로 싣는다', () => {
    const items: ReplaceAnnotationsItem[] = [
      {
        classId: 'c9',
        geometryType: 'rectangle',
        geometry: {x: 1, y: 2, width: 3, height: 4},
      },
    ];
    const parsed = JSON.parse(buildFormatPreview(sample, classes, items).content) as {
      annotations: Array<{class_name: string | null; geometry: unknown}>;
    };
    expect(parsed.annotations[0]).toEqual(
      expect.objectContaining({
        class_name: null,
        geometry: {x: 1, y: 2, width: 3, height: 4},
      })
    );
  });
});
