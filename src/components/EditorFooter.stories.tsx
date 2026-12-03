import EditorFooter from '@/components/EditorFooter';

import type {Meta, StoryObj} from '@storybook/react-vite';

const meta = {
  title: 'Editor3D/EditorFooter',
  component: EditorFooter,
  tags: ['autodocs'],
} satisfies Meta<typeof EditorFooter>;

export default meta;

type Story = StoryObj<typeof meta>;

export const Default: Story = {
  args: {
    annotationCount: 5,
    scale: 1,
    sampleStatus: 'in_progress',
    onScaleChange: () => {},
    onFitToScreen: () => {},
  },
};

/** Label statistics, and the zoom picker spans the 3D limits. */
export const PointCloud: Story = {
  args: {
    annotationCount: 2,
    scale: 1.5,
    minScale: 0.05,
    maxScale: 20,
    sampleStatus: 'in_progress',
    onScaleChange: () => {},
    onFitToScreen: () => {},
    pointCloudStats: {
      total: 281815,
      labeled: 51699,
      byClass: [
        {name: 'ground', count: 41230},
        {name: 'building', count: 10469},
      ],
    },
  },
};

/** A placement click is sitting on a box corner: the status bar names the point. */
export const Snapped: Story = {
  args: {
    annotationCount: 2,
    scale: 1,
    sampleStatus: 'in_progress',
    onScaleChange: () => {},
    onFitToScreen: () => {},
    snap: {position: [12.3456, -4.5, 0.75], source: 'cuboid'},
    snapUnit: 'm',
    snapPrecision: 3,
  },
};

/** Read-only readout: without onScaleChange the zoom stays a plain label. */
export const StaticZoom: Story = {
  args: {
    annotationCount: 0,
    scale: 0.25,
  },
};
