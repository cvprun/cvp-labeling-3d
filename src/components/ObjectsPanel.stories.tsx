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
