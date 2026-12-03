import ToolSidebar from '@/components/ToolSidebar';

import type {Meta, StoryObj} from '@storybook/react-vite';

const meta = {
  title: 'Editor3D/ToolSidebar',
  component: ToolSidebar,
  tags: ['autodocs'],
} satisfies Meta<typeof ToolSidebar>;

export default meta;

type Story = StoryObj<typeof meta>;

export const Default: Story = {
  args: {activeTool: 'select'},
};

export const CuboidActive: Story = {
  args: {activeTool: 'cuboid'},
};

export const Polygon3DActive: Story = {
  args: {activeTool: 'polygon-3d'},
};

// Right-click the cuboid or 3D polygon buttons to open the class picker.
export const WithClassMenu: Story = {
  args: {
    activeTool: 'cuboid',
    activeClassId: 'c1',
    toolClassOptions: {
      cuboid: [
        {id: 'c1', name: 'Car', color: '#ef4444', hotkey: '1'},
        {id: 'c2', name: 'Truck', color: '#22c55e', hotkey: '2'},
      ],
      'polygon-3d': [{id: 'c3', name: 'Road', color: '#3b82f6', hotkey: null}],
    },
  },
};

// Right-click the cuboid button: the list scrolls and the filter input
// narrows it as you type.
export const WithManyClasses: Story = {
  args: {
    activeTool: 'cuboid',
    activeClassId: 'c7',
    toolClassOptions: {
      cuboid: Array.from({length: 30}, (_, i) => ({
        id: `c${i}`,
        name: `Class ${i}`,
        color: `hsl(${(i * 47) % 360} 70% 50%)`,
        hotkey: i < 9 ? String(i + 1) : null,
      })),
    },
  },
};
