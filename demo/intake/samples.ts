import type {DemoSampleSet} from '~/intake/demo-samples';

/** 3D 데모 샘플(`public/samples/`). labeling.cvp.run 의 공식 데이터셋에서 줄인 파일을 옮겼다. */
export const DEMO_SAMPLES: readonly DemoSampleSet[] = [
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
