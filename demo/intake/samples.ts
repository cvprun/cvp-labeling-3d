import type {DemoSampleSet} from '~/intake/demo-samples';

/**
 * 3D 데모 샘플(`public/samples/`). PandaSet 은 www.cvp.run 의 3D 편집기 그림이 쓰는 라이다 프레임을
 * `scripts/pandaset-sample.mjs` 로 바꾼 것이고(라벨 포함), 나머지는 labeling.cvp.run 의 공식 데이터셋에서 줄인
 * 파일을 옮겼다.
 */
export const DEMO_SAMPLES: readonly DemoSampleSet[] = [
  {
    id: 'pandaset',
    name: 'PandaSet LiDAR',
    files: ['pandaset/pandaset-001-040.ply', 'pandaset/pandaset.cvp.json'],
    bytes: 1_307_917,
    labels: 67,
    thumb: 'pandaset/thumb.png',
    license: 'CC BY 4.0',
    source: 'https://pandaset.org',
  },
  {
    id: 'bunny',
    name: 'Stanford Bunny',
    files: ['stanford-bunny/bunny.ply'],
    bytes: 431_483,
    thumb: 'stanford-bunny/thumb.png',
    license: 'Stanford 3D Scanning Repository',
    source: 'http://graphics.stanford.edu/data/3Dscanrep/',
  },
  {
    id: 'redwood',
    name: 'Redwood Living Room',
    files: ['redwood/fragment.pcd'],
    bytes: 1_818_776,
    thumb: 'redwood/thumb.png',
    license: 'Public Domain',
    source: 'http://redwood-data.org/indoor/',
  },
];
