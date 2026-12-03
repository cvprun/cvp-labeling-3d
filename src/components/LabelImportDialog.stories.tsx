import LabelImportDialog from '@/components/LabelImportDialog';
import type {ClassDef} from '@/types/dataset';

import type {Meta, StoryObj} from '@storybook/react-vite';

const cls = (id: string, name: string, color: string): ClassDef => ({
  id,
  dataset_id: 'd1',
  name,
  color,
  geometry_type: 'point_segmentation',
  hotkey: null,
  settings: {},
  sort_order: 0,
  created_at: '',
  updated_at: '',
});

const meta = {
  title: 'Editor3D/LabelImportDialog',
  component: LabelImportDialog,
  parameters: {layout: 'centered'},
  args: {
    open: true,
    onOpenChange: () => {},
    onConfirm: () => {},
    classes: [
      cls('c-car', 'car', '#ef4444'),
      cls('c-road', 'road', '#3b82f6'),
      cls('c-building', 'building', '#22c55e'),
    ],
    values: [
      {value: 0, count: 120_000},
      {value: 10, count: 4_231},
      {value: 40, count: 88_120},
      {value: 50, count: 30_555},
    ],
  },
} satisfies Meta<typeof LabelImportDialog>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Default: Story = {};

export const WithRememberedMapping: Story = {
  args: {
    defaultMapping: {0: null, 10: 'c-car', 40: 'c-road', 50: 'c-building'},
  },
};
