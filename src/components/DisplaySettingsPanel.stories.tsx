import {useState} from 'react';

import type {OrbitPivotMode} from '@/lib/orbit-drag';
import type {SegVisibilityMode} from '@/lib/point-cloud-visibility';

import DisplaySettingsPanel from '@/components/DisplaySettingsPanel';

import type {Meta, StoryObj} from '@storybook/react-vite';

const meta = {
  title: 'Editor3D/DisplaySettingsPanel',
  component: DisplaySettingsPanel,
  tags: ['autodocs'],
} satisfies Meta<typeof DisplaySettingsPanel>;

export default meta;

// 패널은 `pointCloud` 를 반드시 받지만 스토리가 render 안의 상태로 넘기므로 args 는 비워 둔다.
type Story = StoryObj<typeof DisplaySettingsPanel>;

/** Appearance, overlays, 3D view and dimension sections, wired to local state. */
export const PointCloud: Story = {
  render: function PointCloudStory() {
    const [upAxis, setUpAxis] = useState<'y' | 'z'>('z');
    const [segVisibilityMode, setSegVisibilityMode] =
      useState<SegVisibilityMode>('all');
    const [sliceRange, setSliceRange] = useState<[number, number]>([0, 1]);
    const [showOrthoViews, setShowOrthoViews] = useState(true);
    const [continuousRotation, setContinuousRotation] = useState(true);
    const [orbitPivotMode, setOrbitPivotMode] = useState<OrbitPivotMode>('center');

    return (
      <div className="w-72 overflow-y-auto border bg-sidebar">
        <DisplaySettingsPanel
          pointCloud={{
            upAxis,
            onUpAxisChange: setUpAxis,
            segVisibilityMode,
            onSegVisibilityModeChange: setSegVisibilityMode,
            sliceRange,
            onSliceRangeChange: setSliceRange,
            showOrthoViews,
            onShowOrthoViewsChange: setShowOrthoViews,
            continuousRotation,
            onContinuousRotationChange: setContinuousRotation,
            orbitPivotMode,
            onOrbitPivotModeChange: setOrbitPivotMode,
          }}
        />
      </div>
    );
  },
};
