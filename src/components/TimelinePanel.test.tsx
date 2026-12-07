import {fireEvent, render, screen} from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import {describe, expect, it, vi} from 'vitest';

vi.mock('@/i18n/useEditorI18n', () => ({
  useEditorI18n: () => ({
    t: (key: string, opts?: Record<string, unknown>) =>
      opts ? `${key}:${JSON.stringify(opts)}` : key,
    changeLanguage: vi.fn(),
    getCurrentLanguage: () => 'en',
  }),
}));

import TimelinePanel from '@/components/TimelinePanel';
import type {EditorAnnotation} from '@/store/annotation-editor';
import type {ClassDef} from '@/types/dataset';

const classes: ClassDef[] = [
  {
    id: 'c1',
    dataset_id: 'p1',
    name: 'person',
    color: '#ef4444',
    geometry_type: 'cuboid',
    hotkey: null,
    settings: {},
    sort_order: 0,
    created_at: '',
    updated_at: '',
  },
];

const annotations: EditorAnnotation[] = [
  {
    id: 'a1',
    serverId: null,
    classId: 'c1',
    geometryType: 'cuboid',
    geometry: {position: [0, 0, 0], dimensions: [1, 1, 1], rotation: [0, 0, 0]},
    isLocked: false,
    isHidden: false,
    frameIndex: 5,
    trackId: 't1',
  },
  {
    id: 'a2',
    serverId: null,
    classId: 'c1',
    geometryType: 'cuboid',
    geometry: {position: [2, 0, 0], dimensions: [1, 1, 1], rotation: [0, 0, 0]},
    isLocked: false,
    isHidden: false,
    frameIndex: 40,
    trackId: 't1',
  },
];

function setup(props: Partial<React.ComponentProps<typeof TimelinePanel>> = {}) {
  const onSeek = vi.fn();
  const onTogglePlay = vi.fn();
  const onSelectObject = vi.fn();
  render(
    <TimelinePanel
      annotations={annotations}
      classes={classes}
      totalFrames={100}
      currentFrame={10}
      fps={30}
      isPlaying={false}
      onSeek={onSeek}
      onTogglePlay={onTogglePlay}
      onSelectObject={onSelectObject}
      {...props}
    />
  );
  return {onSeek, onTogglePlay, onSelectObject};
}

describe('TimelinePanel', () => {
  it('always shows playback controls and frame counter, never a blank panel', () => {
    setup({annotations: []});
    // Controls render even with no objects, so the panel is never empty.
    expect(
      screen.getByRole('button', {name: 'annotate.frameFirst'})
    ).toBeInTheDocument();
    expect(
      screen.getByRole('button', {name: 'annotate.framePlay'})
    ).toBeInTheDocument();
    expect(screen.getByText('annotate.timeline.noObjects')).toBeInTheDocument();
    // Current / max frame readout (totalFrames 100 → max 99).
    expect(screen.getByText('10 / 99')).toBeInTheDocument();
  });

  it('renders an object track labelled by its class', () => {
    setup();
    expect(screen.getByText('person')).toBeInTheDocument();
  });

  it('seeks to first / last frame from the jump buttons', async () => {
    const user = userEvent.setup();
    const {onSeek} = setup();
    await user.click(screen.getByRole('button', {name: 'annotate.frameFirst'}));
    expect(onSeek).toHaveBeenCalledWith(0);
    await user.click(screen.getByRole('button', {name: 'annotate.frameLast'}));
    expect(onSeek).toHaveBeenCalledWith(99);
  });

  it('selects the object and seeks when a keyframe marker is clicked', async () => {
    const user = userEvent.setup();
    const {onSeek, onSelectObject} = setup();
    await user.click(screen.getByRole('button', {name: 'person · 40'}));
    expect(onSelectObject).toHaveBeenCalledWith('a2');
    expect(onSeek).toHaveBeenCalledWith(40);
  });

  it('toggles playback', async () => {
    const user = userEvent.setup();
    const {onTogglePlay} = setup();
    await user.click(screen.getByRole('button', {name: 'annotate.framePlay'}));
    expect(onTogglePlay).toHaveBeenCalled();
  });

  it('zooms the lane area in with the mouse wheel and resets via the badge', async () => {
    const user = userEvent.setup();
    setup();
    const lane = screen.getByTestId('timeline-lane');
    const content = screen.getByTestId('timeline-lane-content');
    expect(content).toHaveStyle({width: '100%'});

    // Wheel up (negative deltaY) zooms in → content grows past the viewport.
    fireEvent.wheel(lane, {deltaY: -300});
    const zoomed = parseFloat(content.style.width);
    expect(zoomed).toBeGreaterThan(100);

    // Further wheel up keeps zooming.
    fireEvent.wheel(lane, {deltaY: -300});
    expect(parseFloat(content.style.width)).toBeGreaterThan(zoomed);

    // The reset badge appears while zoomed and restores the fit-to-panel view.
    await user.click(screen.getByRole('button', {name: /×$/, hidden: true}));
    expect(content).toHaveStyle({width: '100%'});
  });

  it('never zooms out past the fit-to-panel width', () => {
    setup();
    const lane = screen.getByTestId('timeline-lane');
    const content = screen.getByTestId('timeline-lane-content');
    fireEvent.wheel(lane, {deltaY: 300});
    expect(content).toHaveStyle({width: '100%'});
  });

  it('pans instead of zooming when shift is held', () => {
    setup();
    const lane = screen.getByTestId('timeline-lane');
    const content = screen.getByTestId('timeline-lane-content');
    fireEvent.wheel(lane, {deltaY: 300, shiftKey: true});
    expect(content).toHaveStyle({width: '100%'});
  });

  it('names its region and shows a frameless object nowhere', () => {
    setup({
      annotations: [
        ...annotations,
        {...annotations[0], id: 'label', frameIndex: null, trackId: null},
      ],
    });
    expect(
      screen.getByRole('region', {name: 'annotate.timeline.title'})
    ).toBeInTheDocument();
    expect(screen.getAllByRole('button', {name: /^person · /})).toHaveLength(2);
  });

  it('seeks while dragging across the lanes', () => {
    const {onSeek} = setup();
    const lane = screen.getByTestId('timeline-lane');
    const content = screen.getByTestId('timeline-lane-content');
    content.getBoundingClientRect = () =>
      ({left: 0, width: 200, top: 0, height: 50, right: 200, bottom: 50}) as DOMRect;
    lane.setPointerCapture = () => {};
    lane.hasPointerCapture = () => true;
    fireEvent.pointerDown(lane, {clientX: 100, pointerId: 1, buttons: 1});
    expect(onSeek).toHaveBeenLastCalledWith(50);
    fireEvent.pointerMove(lane, {clientX: 198, pointerId: 1, buttons: 1});
    expect(onSeek).toHaveBeenLastCalledWith(98);
  });

  it('marks the loaded frames as runs under the ruler', () => {
    setup({readyFrames: [3, 4, 5, 9]});
    expect(screen.getAllByTestId('timeline-ready')).toHaveLength(2);
  });

  it('adds a point-label row only when some frame has point labels', () => {
    setup();
    expect(screen.queryByText('annotate.timeline.segmentation')).toBeNull();
    setup({segmentationFrames: [0, 7]});
    expect(screen.getByText('annotate.timeline.segmentation')).toBeInTheDocument();
    expect(screen.getAllByTestId('timeline-seg-frame')).toHaveLength(2);
  });
});
