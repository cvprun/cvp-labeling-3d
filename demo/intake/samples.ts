import type {DemoSampleSet} from '~/intake/demo-samples';

/** 시퀀스 묶음: 프레임 40개를 담은 zip 하나와 그 라벨. */
const sequence = (file: string) =>
  ({
    files: [`sequence/${file}.zip`, `sequence/${file}.cvp.json`],
    thumb: `sequence/thumbs/${file}.png`,
    license: 'CC BY 4.0',
    source: 'https://pandaset.org',
  }) as const;

/**
 * 3D 데모 샘플(`public/samples/`). 카드는 한 줄에 세 장이라 첫 줄이 단일 클라우드, 둘째 줄이 시퀀스다.
 *
 * - 단일 클라우드: PandaSet 은 www.cvp.run 의 3D 편집기 그림이 쓰는 라이다 프레임을 `scripts/pandaset-sample.mjs`
 *   로 바꾼 것이고(라벨 포함), 나머지는 labeling.cvp.run 의 공식 데이터셋에서 줄인 파일을 옮겼다
 * - 시퀀스(`sequence/`): PandaSet 의 시퀀스 004(교차로) · 018(거리) · 115(주행)에서 `scripts/pandaset-sequences.py`
 *   로 만든 라이다 40 프레임과 큐보이드 트랙(115 는 프레임별 점 분할도). 라벨 수는 키프레임과 분할 줄의 수다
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
  {
    id: 'pandasetIntersection',
    name: 'PandaSet Intersection',
    ...sequence('pandaset-004'),
    bytes: 2_787_484,
    labels: 256,
  },
  {
    id: 'pandasetStreet',
    name: 'PandaSet Street',
    ...sequence('pandaset-018'),
    bytes: 2_868_760,
    labels: 296,
  },
  {
    id: 'pandasetDriving',
    name: 'PandaSet Driving',
    ...sequence('pandaset-115'),
    bytes: 2_672_860,
    labels: 684,
  },
];
