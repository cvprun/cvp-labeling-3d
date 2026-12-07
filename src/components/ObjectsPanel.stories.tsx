import type {EditorAnnotation} from '@/store/annotation-editor';
import type {ClassDef} from '@/types/dataset';

import ObjectsPanel from '@/components/ObjectsPanel';

import type {Meta, StoryObj} from '@storybook/react-vite';

const classes: ClassDef[] = [
  {
    id: 'c1',
    dataset_id: 'p1',
    name: 'person',
    color: '#ef4444',
    geometry_type: 'cuboid',
    hotkey: '1',
    settings: {},
    sort_order: 0,
    created_at: '',
    updated_at: '',
  },
  {
    id: 'c2',
    dataset_id: 'p1',
    name: 'car',
    color: '#3b82f6',
    geometry_type: 'polygon_3d',
    hotkey: '2',
    settings: {},
    sort_order: 1,
    created_at: '',
    updated_at: '',
  },
];

const meta = {
  title: 'Editor3D/ObjectsPanel',
  component: ObjectsPanel,
  tags: ['autodocs'],
} satisfies Meta<typeof ObjectsPanel>;

export default meta;

type Story = StoryObj<typeof meta>;

export const Empty: Story = {
  args: {annotations: [], classes},
};

export const WithObjects: Story = {
  args: {
    classes,
    annotations: [
      {
        id: 'a1',
        serverId: null,
        classId: 'c1',
        geometryType: 'cuboid',
        geometry: {position: [0, 0, 0], dimensions: [1, 1, 1], rotation: [0, 0, 0]},
        isLocked: false,
        isHidden: false,
      },
      {
        id: 'a2',
        serverId: null,
        classId: 'c2',
        geometryType: 'polygon_3d',
        geometry: {exterior: []},
        isLocked: true,
        isHidden: false,
      },
    ],
    selectedIds: ['a1'],
  },
};

const labelClasses: ClassDef[] = [
  ...classes,
  {
    id: 'lc1',
    dataset_id: 'p1',
    name: 'cat',
    color: '#22c55e',
    geometry_type: 'classification',
    hotkey: '3',
    settings: {},
    sort_order: 2,
    created_at: '',
    updated_at: '',
  },
  {
    id: 'lc2',
    dataset_id: 'p1',
    name: 'indoor',
    color: '#f59e0b',
    geometry_type: 'classification',
    hotkey: '4',
    settings: {},
    sort_order: 3,
    created_at: '',
    updated_at: '',
  },
];

/** Sample-level labels sit above the object list as removable chips. */
export const WithSampleLabels: Story = {
  args: {
    classes: labelClasses,
    annotations: [
      {
        id: 'a1',
        serverId: null,
        classId: 'c1',
        geometryType: 'cuboid',
        geometry: {position: [0, 0, 0], dimensions: [1, 1, 1], rotation: [0, 0, 0]},
        isLocked: false,
        isHidden: false,
      },
      {
        id: 'l1',
        serverId: null,
        classId: 'lc1',
        geometryType: 'classification',
        geometry: {},
        isLocked: false,
        isHidden: false,
        frameIndex: null,
        trackId: null,
      },
      {
        id: 'l2',
        serverId: null,
        classId: 'lc2',
        geometryType: 'classification',
        geometry: {},
        isLocked: false,
        isHidden: false,
        frameIndex: null,
        trackId: null,
      },
    ],
  },
};

/** A pure classification sample: labels only, no shapes to list. */
export const LabelsOnly: Story = {
  args: {
    classes: labelClasses,
    annotations: [
      {
        id: 'l1',
        serverId: null,
        classId: 'lc1',
        geometryType: 'classification',
        geometry: {},
        isLocked: false,
        isHidden: false,
        frameIndex: null,
        trackId: null,
      },
    ],
    selectedIds: ['l1'],
  },
};

const box = (
  id: string,
  frameIndex: number,
  trackId: string | null,
  x: number
): EditorAnnotation => ({
  id,
  serverId: null,
  classId: 'c1',
  geometryType: 'cuboid',
  geometry: {position: [x, 0, 0], dimensions: [1, 1, 1], rotation: [0, 0, 0]},
  isLocked: false,
  isHidden: false,
  frameIndex,
  trackId,
});

/**
 * 시퀀스: 키프레임이 셋인 트랙은 접는 묶음이고(f0–24), 한 프레임에만 있는 객체는 낱 행이다. 장면에서 트랙의 보간
 * 객체(`virt_track-a_12`)를 골라 묶음이 고른 것으로 보이고, 지금 프레임(12)의 배지가 강조된다.
 */
export const Sequence: Story = {
  args: {
    classes,
    isSequence: true,
    currentFrame: 12,
    annotations: [
      box('k0', 0, 'track-a', 0),
      box('k1', 12, 'track-a', 4),
      box('k2', 24, 'track-a', 8),
      box('lone', 5, null, -3),
    ],
    selectedIds: ['virt_track-a_12'],
    onMergeTrack: () => {},
    onDetachTrack: () => {},
  },
};
