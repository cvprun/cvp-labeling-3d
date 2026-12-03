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

import DimensionsPanel from '@/components/DimensionsPanel';
import type {EditorDimension} from '@/store/annotation-editor';

function makeDimension(overrides: Partial<EditorDimension> = {}): EditorDimension {
  return {
    id: 'dim-1',
    serverId: null,
    kind: 'aligned',
    geometry: {
      points: [
        [0, 0, 0],
        [3, 4, 0],
      ],
      plane: 'xy',
      offset: 1,
    },
    label: null,
    isLocked: false,
    isHidden: false,
    ...overrides,
  };
}

const baseProps = {
  selectedId: null,
  unit: 'm' as const,
  precision: 3,
  onSelect: vi.fn(),
  onHover: vi.fn(),
  onUpdateGeometry: vi.fn(),
  onUpdate: vi.fn(),
  onDelete: vi.fn(),
};

describe('DimensionsPanel', () => {
  it('shows an empty state with the shortcut hint', () => {
    render(<DimensionsPanel {...baseProps} dimensions={[]} />);
    expect(screen.getByText('annotate.dimension.empty')).toBeInTheDocument();
    expect(screen.getByText('annotate.dimension.emptyHint')).toBeInTheDocument();
  });

  it('labels a dimension with its measured value', () => {
    render(<DimensionsPanel {...baseProps} dimensions={[makeDimension()]} />);
    // 3-4-5 삼각형이므로 5m.
    expect(screen.getByText('5.000 m')).toBeInTheDocument();
  });

  it('prefers a user label over the kind name, keeping the value badge', () => {
    render(
      <DimensionsPanel {...baseProps} dimensions={[makeDimension({label: 'span'})]} />
    );
    expect(screen.getByText('span')).toBeInTheDocument();
    expect(
      screen.queryByText('annotate.dimension.kind.aligned')
    ).not.toBeInTheDocument();
    // The measured value stays visible as the row badge.
    expect(screen.getByText('5.000 m')).toBeInTheDocument();
  });

  it('renders an angle in degrees', () => {
    render(
      <DimensionsPanel
        {...baseProps}
        dimensions={[
          makeDimension({
            kind: 'angle',
            geometry: {
              points: [
                [1, 0, 0],
                [0, 0, 0],
                [0, 1, 0],
              ],
              plane: 'xy',
              offset: 1,
            },
          }),
        ]}
      />
    );
    expect(screen.getByText('90.0°')).toBeInTheDocument();
  });

  it('selects a dimension when its row is clicked', async () => {
    const onSelect = vi.fn();
    render(
      <DimensionsPanel
        {...baseProps}
        dimensions={[makeDimension()]}
        onSelect={onSelect}
      />
    );
    await userEvent.click(screen.getByText('5.000 m'));
    expect(onSelect).toHaveBeenCalledWith('dim-1');
  });

  it('toggles visibility and lock through the row actions', async () => {
    const onUpdate = vi.fn();
    render(
      <DimensionsPanel
        {...baseProps}
        dimensions={[makeDimension()]}
        onUpdate={onUpdate}
      />
    );
    await userEvent.click(screen.getByLabelText('annotate.dimension.toggleVisibility'));
    expect(onUpdate).toHaveBeenCalledWith('dim-1', {isHidden: true});
    await userEvent.click(screen.getByLabelText('annotate.dimension.toggleLock'));
    expect(onUpdate).toHaveBeenCalledWith('dim-1', {isLocked: true});
  });

  it('does not offer deletion for a locked dimension', () => {
    render(
      <DimensionsPanel {...baseProps} dimensions={[makeDimension({isLocked: true})]} />
    );
    expect(screen.getByLabelText('annotate.dimension.delete')).toBeDisabled();
  });

  it('unfolds the inline editor through the row chevron', async () => {
    render(<DimensionsPanel {...baseProps} dimensions={[makeDimension()]} />);
    expect(screen.queryByText('annotate.dimension.plane')).not.toBeInTheDocument();

    await userEvent.click(screen.getByLabelText('annotate.objects.showProperties'));
    expect(screen.getByText('annotate.dimension.plane')).toBeInTheDocument();

    await userEvent.click(screen.getByLabelText('annotate.objects.hideProperties'));
    expect(screen.queryByText('annotate.dimension.plane')).not.toBeInTheDocument();
  });

  it('selects and unfolds on double-click', async () => {
    const onSelect = vi.fn();
    render(
      <DimensionsPanel
        {...baseProps}
        dimensions={[makeDimension()]}
        onSelect={onSelect}
      />
    );
    await userEvent.dblClick(screen.getByText('5.000 m'));
    expect(onSelect).toHaveBeenCalledWith('dim-1');
    expect(screen.getByText('annotate.dimension.plane')).toBeInTheDocument();
  });

  it('offers the axis picker only for an axis dimension', async () => {
    const {rerender} = render(
      <DimensionsPanel {...baseProps} dimensions={[makeDimension()]} />
    );
    await userEvent.click(screen.getByLabelText('annotate.objects.showProperties'));
    expect(screen.queryByText('annotate.dimension.axis')).not.toBeInTheDocument();

    // The unfolded state is keyed by id, so it survives the kind change.
    rerender(
      <DimensionsPanel
        {...baseProps}
        dimensions={[
          makeDimension({
            kind: 'axis',
            geometry: {
              points: [
                [0, 0, 0],
                [3, 4, 0],
              ],
              plane: 'xy',
              offset: 1,
              axis: 'x',
            },
          }),
        ]}
      />
    );
    expect(screen.getByText('annotate.dimension.axis')).toBeInTheDocument();
  });

  it('changes the plane through the picker', async () => {
    const onUpdateGeometry = vi.fn();
    render(
      <DimensionsPanel
        {...baseProps}
        dimensions={[makeDimension()]}
        selectedId="dim-1"
        onUpdateGeometry={onUpdateGeometry}
      />
    );
    await userEvent.click(screen.getByLabelText('annotate.objects.showProperties'));
    await userEvent.click(screen.getByRole('button', {name: 'yz'}));
    expect(onUpdateGeometry).toHaveBeenCalledWith(
      'dim-1',
      expect.objectContaining({plane: 'yz'})
    );
  });

  it('clears the text offset back to centre', async () => {
    const onUpdateGeometry = vi.fn();
    render(
      <DimensionsPanel
        {...baseProps}
        dimensions={[
          makeDimension({
            geometry: {
              points: [
                [0, 0, 0],
                [3, 4, 0],
              ],
              plane: 'xy',
              offset: 1,
              textOffset: [0.8, 0.5],
            },
          }),
        ]}
        selectedId="dim-1"
        onUpdateGeometry={onUpdateGeometry}
      />
    );
    await userEvent.click(screen.getByLabelText('annotate.objects.showProperties'));
    await userEvent.click(screen.getByText('annotate.dimension.resetTextOffset'));
    expect(onUpdateGeometry).toHaveBeenCalledWith(
      'dim-1',
      expect.objectContaining({textOffset: undefined})
    );
  });
});
