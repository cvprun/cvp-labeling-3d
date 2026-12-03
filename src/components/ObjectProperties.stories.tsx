import ObjectProperties from '@/components/ObjectProperties';

import type {Meta, StoryObj} from '@storybook/react-vite';

const meta = {
  title: 'Editor3D/ObjectProperties',
  component: ObjectProperties,
  tags: ['autodocs'],
} satisfies Meta<typeof ObjectProperties>;

export default meta;

type Story = StoryObj<typeof meta>;

export const Cuboid: Story = {
  args: {
    annotation: {
      id: 'a1',
      serverId: null,
      classId: 'c1',
      geometryType: 'cuboid',
      geometry: {
        position: [1.2, 0.5, -3],
        dimensions: [4.5, 1.8, 1.6],
        rotation: [0, 0.4, 0],
      },
      isLocked: false,
      isHidden: false,
    },
  },
};

export const Polygon3D: Story = {
  args: {
    annotation: {
      id: 'a1',
      serverId: null,
      classId: 'c1',
      geometryType: 'polygon_3d',
      geometry: {
        exterior: [
          [0, 0, 0],
          [10, 0, 0],
          [10, 10, 0],
          [0, 10, 0],
        ],
      },
      isLocked: false,
      isHidden: false,
    },
  },
};
