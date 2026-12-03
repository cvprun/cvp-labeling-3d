import {render, screen} from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import {describe, expect, it, vi} from 'vitest';

// i18n 은 키를 그대로 돌려주게 두고 키로 단언한다.
vi.mock('@/i18n/useEditorI18n', () => ({
  useEditorI18n: () => ({
    t: (key: string) => key,
    changeLanguage: vi.fn(),
    getCurrentLanguage: () => 'en',
  }),
}));

import GuidesPanel from '@/components/GuidesPanel';
import type {EditorGuide} from '@/store/annotation-editor';

function makeAxisGuide(overrides: Partial<EditorGuide> = {}): EditorGuide {
  return {
    id: 'g-1',
    serverId: null,
    kind: 'axis',
    geometry: {points: [[0, 0, 0]], axis: 'x'},
    label: null,
    isLocked: false,
    isHidden: false,
    ...overrides,
  };
}

function makeSegmentGuide(overrides: Partial<EditorGuide> = {}): EditorGuide {
  return {
    id: 'g-2',
    serverId: null,
    kind: 'segment',
    geometry: {
      points: [
        [0, 0, 0],
        [3, 4, 0],
      ],
    },
    label: null,
    isLocked: false,
    isHidden: false,
    ...overrides,
  };
}

const baseProps = {
  selectedId: null,
  onSelect: vi.fn(),
  onHover: vi.fn(),
  onUpdateGeometry: vi.fn(),
  onUpdate: vi.fn(),
  onDelete: vi.fn(),
};

describe('GuidesPanel', () => {
  it('shows an empty state with the shortcut hint', () => {
    render(<GuidesPanel {...baseProps} guides={[]} />);
    expect(screen.getByText('annotate.guide.empty')).toBeInTheDocument();
    expect(screen.getByText('annotate.guide.emptyHint')).toBeInTheDocument();
  });

  it('labels an axis guide with its axis and kind', () => {
    render(<GuidesPanel {...baseProps} guides={[makeAxisGuide()]} />);
    expect(screen.getByText('X · annotate.guide.kind.axis')).toBeInTheDocument();
  });

  it('prefers a user label over the default', () => {
    render(
      <GuidesPanel {...baseProps} guides={[makeAxisGuide({label: 'floor line'})]} />
    );
    expect(screen.getByText('floor line')).toBeInTheDocument();
  });

  it('selects a guide when its row is clicked', async () => {
    const onSelect = vi.fn();
    render(
      <GuidesPanel {...baseProps} guides={[makeAxisGuide()]} onSelect={onSelect} />
    );
    await userEvent.click(screen.getByText('X · annotate.guide.kind.axis'));
    expect(onSelect).toHaveBeenCalledWith('g-1');
  });

  it('toggles visibility and lock through the row actions', async () => {
    const onUpdate = vi.fn();
    render(
      <GuidesPanel {...baseProps} guides={[makeAxisGuide()]} onUpdate={onUpdate} />
    );
    await userEvent.click(screen.getByLabelText('annotate.guide.toggleVisibility'));
    expect(onUpdate).toHaveBeenCalledWith('g-1', {isHidden: true});
    await userEvent.click(screen.getByLabelText('annotate.guide.toggleLock'));
    expect(onUpdate).toHaveBeenCalledWith('g-1', {isLocked: true});
  });

  it('does not offer deletion for a locked guide', () => {
    render(<GuidesPanel {...baseProps} guides={[makeAxisGuide({isLocked: true})]} />);
    expect(screen.getByLabelText('annotate.guide.delete')).toBeDisabled();
  });

  it('unfolds the inline editor through the row chevron', async () => {
    render(<GuidesPanel {...baseProps} guides={[makeAxisGuide()]} />);
    expect(screen.queryByText('annotate.guide.axis')).not.toBeInTheDocument();

    await userEvent.click(screen.getByLabelText('annotate.objects.showProperties'));
    expect(screen.getByText('annotate.guide.axis')).toBeInTheDocument();

    await userEvent.click(screen.getByLabelText('annotate.objects.hideProperties'));
    expect(screen.queryByText('annotate.guide.axis')).not.toBeInTheDocument();
  });

  it('selects and unfolds on double-click', async () => {
    const onSelect = vi.fn();
    render(
      <GuidesPanel {...baseProps} guides={[makeAxisGuide()]} onSelect={onSelect} />
    );
    await userEvent.dblClick(screen.getByText('X · annotate.guide.kind.axis'));
    expect(onSelect).toHaveBeenCalledWith('g-1');
    expect(screen.getByText('annotate.guide.axis')).toBeInTheDocument();
  });

  it('offers the axis picker only for an axis guide', async () => {
    render(<GuidesPanel {...baseProps} guides={[makeSegmentGuide()]} />);
    await userEvent.click(screen.getByLabelText('annotate.objects.showProperties'));
    expect(screen.queryByText('annotate.guide.axis')).not.toBeInTheDocument();
    // Segment guides expose the infinite toggle instead.
    expect(screen.getByText('annotate.guide.infinite')).toBeInTheDocument();
  });

  it('changes the axis through the picker', async () => {
    const onUpdateGeometry = vi.fn();
    render(
      <GuidesPanel
        {...baseProps}
        guides={[makeAxisGuide()]}
        selectedId="g-1"
        onUpdateGeometry={onUpdateGeometry}
      />
    );
    await userEvent.click(screen.getByLabelText('annotate.objects.showProperties'));
    await userEvent.click(screen.getByRole('button', {name: 'y'}));
    expect(onUpdateGeometry).toHaveBeenCalledWith(
      'g-1',
      expect.objectContaining({axis: 'y'})
    );
  });

  it('toggles infinite extension on a segment guide', async () => {
    const onUpdateGeometry = vi.fn();
    render(
      <GuidesPanel
        {...baseProps}
        guides={[makeSegmentGuide()]}
        selectedId="g-2"
        onUpdateGeometry={onUpdateGeometry}
      />
    );
    await userEvent.click(screen.getByLabelText('annotate.objects.showProperties'));
    await userEvent.click(screen.getByText('annotate.guide.infiniteOff'));
    expect(onUpdateGeometry).toHaveBeenCalledWith(
      'g-2',
      expect.objectContaining({infinite: true})
    );
  });

  it('shows the length of a segment guide', () => {
    render(
      <GuidesPanel {...baseProps} guides={[makeSegmentGuide()]} selectedId="g-2" />
    );
    // 3-4-5 triangle → length 5.
    expect(screen.getByText('5.000')).toBeInTheDocument();
  });
});
