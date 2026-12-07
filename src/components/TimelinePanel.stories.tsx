import TimelinePanel from '@/components/TimelinePanel';
import type {EditorAnnotation} from '@/store/annotation-editor';
import type {ClassDef} from '@/types/dataset';

import type {Meta, StoryObj} from '@storybook/react-vite';

const CLASSES: ClassDef[] = [
  {
    id: 'car',
    dataset_id: 'd',
    name: 'Car',
    color: '#3b82f6',
    geometry_type: 'cuboid',
    hotkey: '1',
    settings: {},
    sort_order: 0,
    created_at: '',
    updated_at: '',
  },
  {
    id: 'ped',
    dataset_id: 'd',
    name: 'Pedestrian',
    color: '#f97316',
    geometry_type: 'cuboid',
    hotkey: '2',
    settings: {},
    sort_order: 1,
    created_at: '',
    updated_at: '',
  },
];

function keyframe(
  id: string,
  classId: string,
  trackId: string,
  frameIndex: number
): EditorAnnotation {
  return {
    id,
    serverId: id,
    classId,
    geometryType: 'cuboid',
    geometry: {
      position: [frameIndex, 0, 0],
      dimensions: [4, 1.6, 2],
      rotation: [0, 0, 0],
    },
    isLocked: false,
    isHidden: false,
    frameIndex,
    trackId,
  };
}

const TRACKS: EditorAnnotation[] = [
  keyframe('c0', 'car', 'car-1', 0),
  keyframe('c1', 'car', 'car-1', 12),
  keyframe('c2', 'car', 'car-1', 39),
  keyframe('p0', 'ped', 'ped-1', 8),
  keyframe('p1', 'ped', 'ped-1', 24),
];

const meta = {
  title: 'Editor3D/TimelinePanel',
  component: TimelinePanel,
  tags: ['autodocs'],
  args: {
    annotations: TRACKS,
    classes: CLASSES,
    totalFrames: 40,
    currentFrame: 14,
    fps: 10,
    isPlaying: false,
    selectedIds: ['c1'],
    readyFrames: Array.from({length: 17}, (_, i) => i + 6),
    onSeek: () => {},
    onTogglePlay: () => {},
    onSelectObject: () => {},
  },
} satisfies Meta<typeof TimelinePanel>;

export default meta;

type Story = StoryObj<typeof meta>;

/** 트랙 둘, 읽어 둔 프레임 띠(6–22), 고른 키프레임. */
export const Tracks: Story = {};

/** 재생 중이고 몇 프레임에 점 분할이 있다. */
export const PlayingWithPointLabels: Story = {
  args: {isPlaying: true, currentFrame: 30, segmentationFrames: [0, 1, 2, 20]},
};

/** 트랙이 없으면 안내문을 보인다. 재생 단추는 늘 있다. */
export const Empty: Story = {
  args: {annotations: [], readyFrames: [0, 1, 2]},
};
