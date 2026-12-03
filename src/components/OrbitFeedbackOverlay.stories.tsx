import OrbitFeedbackOverlay, {
  type OrbitFeedback,
  type ProjectedDirection,
} from '@/components/OrbitFeedbackOverlay';

import type {Meta, StoryObj} from '@storybook/react-vite';

/** Fires the frame callback once per animation frame, like the render loop. */
function subscribe(cb: () => void) {
  let id = 0;
  const tick = () => {
    cb();
    id = requestAnimationFrame(tick);
  };
  id = requestAnimationFrame(tick);
  return () => cancelAnimationFrame(id);
}

/** A three-quarter view: every axis ring opens into a visible ellipse. */
function projectThreeQuarter(dirs: [number, number, number][]): ProjectedDirection[] {
  const yaw = 0.7;
  const pitch = 0.5;
  return dirs.map(([x, y, z]) => {
    const x1 = x * Math.cos(yaw) + z * Math.sin(yaw);
    const z1 = -x * Math.sin(yaw) + z * Math.cos(yaw);
    const y2 = y * Math.cos(pitch) - z1 * Math.sin(pitch);
    const z2 = y * Math.sin(pitch) + z1 * Math.cos(pitch);
    return {x: x1, y: y2, depth: z2};
  });
}

const meta = {
  title: 'Editor3D/OrbitFeedbackOverlay',
  component: OrbitFeedbackOverlay,
  parameters: {layout: 'fullscreen'},
  decorators: [
    Story => (
      <div className="relative h-[420px] w-full bg-[#0b1220]">
        <Story />
      </div>
    ),
  ],
  args: {
    read: (): OrbitFeedback | null => ({x: 360, y: 210}),
    project: projectThreeQuarter,
    subscribe,
  },
} satisfies Meta<typeof OrbitFeedbackOverlay>;

export default meta;
type Story = StoryObj<typeof meta>;

/** A drag in progress: axis rings centred on the picked point. */
export const Orbiting: Story = {};

/** Pivot near the edge — the rings are clipped by the viewport but still read. */
export const PivotNearEdge: Story = {
  args: {read: () => ({x: 60, y: 380})},
};

/** Nothing in flight: the overlay is invisible. */
export const Idle: Story = {
  args: {read: () => null},
};
