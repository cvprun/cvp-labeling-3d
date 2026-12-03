import {render, screen} from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import {describe, expect, it, vi} from 'vitest';

vi.mock('@/i18n/useEditorI18n', () => ({
  useEditorI18n: () => ({
    t: (key: string) => key,
    changeLanguage: vi.fn(),
    getCurrentLanguage: () => 'en',
  }),
}));

import ObjectsPanel from '@/components/ObjectsPanel';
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
  },
];

describe('ObjectsPanel', () => {
  it('renders empty state when no annotations', () => {
    render(<ObjectsPanel annotations={[]} classes={classes} />);
    expect(screen.getByText('annotate.objects.empty')).toBeInTheDocument();
  });

  it('renders annotation with class name', () => {
    render(<ObjectsPanel annotations={annotations} classes={classes} />);
    expect(screen.getByText('person')).toBeInTheDocument();
  });

  it('fires onSelectionChange when annotation row clicked', async () => {
    const user = userEvent.setup();
    const onSelectionChange = vi.fn();
    render(
      <ObjectsPanel
        annotations={annotations}
        classes={classes}
        onSelectionChange={onSelectionChange}
      />
    );
    await user.click(screen.getByText('person'));
    expect(onSelectionChange).toHaveBeenCalledWith(['a1']);
  });

  it('fires onSetHidden when the hide button is clicked', async () => {
    const user = userEvent.setup();
    const onSetHidden = vi.fn();
    render(
      <ObjectsPanel
        annotations={annotations}
        classes={classes}
        onSetHidden={onSetHidden}
      />
    );
    await user.click(screen.getByRole('button', {name: 'annotate.objects.hide'}));
    expect(onSetHidden).toHaveBeenCalledWith(['a1'], true);
  });

  it('unfolds inline properties under a row via its chevron', async () => {
    const user = userEvent.setup();
    const renderObjectProperties = vi.fn((a: EditorAnnotation) => (
      <div data-testid={`props-${a.id}`} />
    ));
    render(
      <ObjectsPanel
        annotations={annotations}
        classes={classes}
        renderObjectProperties={renderObjectProperties}
      />
    );
    // Folded by default: nothing rendered yet.
    expect(screen.queryByTestId('props-a1')).not.toBeInTheDocument();
    const chevron = screen.getByRole('button', {
      name: 'annotate.objects.showProperties',
    });
    await user.click(chevron);
    expect(screen.getByTestId('props-a1')).toBeInTheDocument();
    // The same button folds it back.
    await user.click(
      screen.getByRole('button', {name: 'annotate.objects.hideProperties'})
    );
    expect(screen.queryByTestId('props-a1')).not.toBeInTheDocument();
  });

  it('hides the fold chevron when no property renderer is wired', () => {
    render(<ObjectsPanel annotations={annotations} classes={classes} />);
    expect(
      screen.queryByRole('button', {name: 'annotate.objects.showProperties'})
    ).not.toBeInTheDocument();
  });

  it('selects and unfolds a row on double-click', async () => {
    const user = userEvent.setup();
    const onSelectionChange = vi.fn();
    render(
      <ObjectsPanel
        annotations={annotations}
        classes={classes}
        onSelectionChange={onSelectionChange}
        renderObjectProperties={a => <div data-testid={`props-${a.id}`} />}
      />
    );
    await user.dblClick(screen.getByText('person'));
    expect(onSelectionChange).toHaveBeenCalledWith(['a1']);
    expect(screen.getByTestId('props-a1')).toBeInTheDocument();
  });

  it('hides the point-objects section when segInstances is undefined', () => {
    render(<ObjectsPanel annotations={annotations} classes={classes} />);
    expect(
      screen.queryByText('annotate.segInstance.objectsTitle')
    ).not.toBeInTheDocument();
  });

  it('renders the point-objects empty hint for an empty instance list', () => {
    render(<ObjectsPanel annotations={[]} classes={classes} segInstances={[]} />);
    expect(screen.getByText('annotate.segInstance.objectsTitle')).toBeInTheDocument();
    expect(screen.getByText('annotate.segInstance.objectsEmpty')).toBeInTheDocument();
  });

  it('fires select and delete callbacks on instance rows', async () => {
    const user = userEvent.setup();
    const onSelectSegInstance = vi.fn();
    const onDeleteSegInstance = vi.fn();
    render(
      <ObjectsPanel
        annotations={[]}
        classes={classes}
        segInstances={[
          {instanceId: 1, className: 'person', color: '#ef4444', count: 42},
          {instanceId: 2, className: 'person', color: '#ef4444', count: 7},
        ]}
        activeSegInstanceId={2}
        onSelectSegInstance={onSelectSegInstance}
        onDeleteSegInstance={onDeleteSegInstance}
      />
    );
    await user.click(screen.getByText('#1'));
    expect(onSelectSegInstance).toHaveBeenCalledWith(1);
    // The active row is marked pressed.
    expect(screen.getByText('#2').closest('[role="button"]')).toHaveAttribute(
      'aria-pressed',
      'true'
    );
    const deleteButtons = screen.getAllByRole('button', {
      name: 'annotate.segInstance.clear',
    });
    await user.click(deleteButtons[0]);
    expect(onDeleteSegInstance).toHaveBeenCalledWith(1);
  });

  it('toggles multi-selection with ctrl+click and merges via the button', async () => {
    const user = userEvent.setup();
    const onToggleSegInstanceSelected = vi.fn();
    const onMergeSegInstances = vi.fn();
    const segInstances = [
      {instanceId: 1, className: 'person', color: '#ef4444', count: 42},
      {instanceId: 2, className: 'person', color: '#ef4444', count: 7},
    ];
    const {rerender} = render(
      <ObjectsPanel
        annotations={[]}
        classes={classes}
        segInstances={segInstances}
        selectedSegInstanceIds={[1]}
        onToggleSegInstanceSelected={onToggleSegInstanceSelected}
        onMergeSegInstances={onMergeSegInstances}
      />
    );
    // One selected: no merge button yet, but the hint shows.
    expect(screen.queryByText('annotate.segInstance.merge')).not.toBeInTheDocument();
    expect(screen.getByText('annotate.segInstance.selectHint')).toBeInTheDocument();
    await user.keyboard('{Control>}');
    await user.click(screen.getByText('#2'));
    await user.keyboard('{/Control}');
    expect(onToggleSegInstanceSelected).toHaveBeenCalledWith(2);

    rerender(
      <ObjectsPanel
        annotations={[]}
        classes={classes}
        segInstances={segInstances}
        selectedSegInstanceIds={[1, 2]}
        onToggleSegInstanceSelected={onToggleSegInstanceSelected}
        onMergeSegInstances={onMergeSegInstances}
      />
    );
    await user.click(screen.getByText('annotate.segInstance.merge'));
    expect(onMergeSegInstances).toHaveBeenCalledWith([1, 2]);
  });

  describe('draw order', () => {
    // Three distinct classes so each row is identifiable by its label.
    const stack: ClassDef[] = ['back', 'middle', 'front'].map((name, i) => ({
      ...classes[0],
      id: `c${i}`,
      name,
    }));
    // Store order is back → front, matching how the canvas draws them.
    const stacked: EditorAnnotation[] = stack.map((c, i) => ({
      ...annotations[0],
      id: `a${i}`,
      classId: c.id,
    }));

    it('lists the front-most object first, like PowerPoint’s selection pane', () => {
      render(<ObjectsPanel annotations={stacked} classes={stack} />);
      const labels = screen
        .getAllByRole('listitem')
        .map(li => li.textContent?.replace(/\s/g, ''));
      expect(labels).toEqual(['front', 'middle', 'back']);
    });

    it('fires onRowContextMenu with the right-clicked object', async () => {
      const user = userEvent.setup();
      const onRowContextMenu = vi.fn();
      render(
        <ObjectsPanel
          annotations={stacked}
          classes={stack}
          onRowContextMenu={onRowContextMenu}
        />
      );
      await user.pointer({
        keys: '[MouseRight]',
        target: screen.getByText('middle'),
      });
      expect(onRowContextMenu).toHaveBeenCalledWith('a1', expect.anything());
    });

    it('shows drag handles only when reordering is possible', () => {
      // Without a reorder handler there is nothing to drop into — no handles.
      const {rerender} = render(
        <ObjectsPanel annotations={stacked} classes={stack} onReorder={vi.fn()} />
      );
      expect(screen.getAllByTestId('object-drag-handle')).toHaveLength(3);

      rerender(<ObjectsPanel annotations={stacked} classes={stack} />);
      expect(screen.queryByTestId('object-drag-handle')).not.toBeInTheDocument();
    });
  });

  describe('sample labels', () => {
    const labelClasses: ClassDef[] = [
      ...classes,
      {
        id: 'lc1',
        dataset_id: 'p1',
        name: 'cat',
        color: '#22c55e',
        geometry_type: 'classification',
        hotkey: null,
        settings: {},
        sort_order: 1,
        created_at: '',
        updated_at: '',
      },
      {
        id: 'lc2',
        dataset_id: 'p1',
        name: 'dog',
        color: '#f59e0b',
        geometry_type: 'classification',
        hotkey: null,
        settings: {},
        sort_order: 2,
        created_at: '',
        updated_at: '',
      },
    ];
    const label = (id: string, classId: string): EditorAnnotation => ({
      id,
      serverId: null,
      classId,
      geometryType: 'classification',
      geometry: {},
      isLocked: false,
      isHidden: false,
      frameIndex: null,
      trackId: null,
    });
    const labels = [label('l1', 'lc1'), label('l2', 'lc2')];

    it('lists labels in their own group, out of the object list', () => {
      render(
        <ObjectsPanel
          annotations={[...annotations, ...labels]}
          classes={labelClasses}
          onReorder={vi.fn()}
        />
      );
      expect(screen.getByText('annotate.objects.labelsTitle')).toBeInTheDocument();
      expect(screen.getByText('cat')).toBeInTheDocument();
      expect(screen.getByText('dog')).toBeInTheDocument();
      // Only the shape is draggable/orderable; the labels are not rows.
      expect(screen.getAllByTestId('object-drag-handle')).toHaveLength(1);
    });

    it('keeps the object list empty when the sample carries labels only', () => {
      render(<ObjectsPanel annotations={labels} classes={labelClasses} />);
      expect(screen.getByText('annotate.objects.empty')).toBeInTheDocument();
      expect(screen.getByText('cat')).toBeInTheDocument();
    });

    it('hides the group when no label is applied', () => {
      render(<ObjectsPanel annotations={annotations} classes={labelClasses} />);
      expect(
        screen.queryByText('annotate.objects.labelsTitle')
      ).not.toBeInTheDocument();
    });

    it('selects a label from its chip and removes it from the X', async () => {
      const user = userEvent.setup();
      const onSelectionChange = vi.fn();
      const onDeleteMany = vi.fn();
      render(
        <ObjectsPanel
          annotations={[...annotations, ...labels]}
          classes={labelClasses}
          onSelectionChange={onSelectionChange}
          onDeleteMany={onDeleteMany}
        />
      );
      await user.click(screen.getByText('cat'));
      expect(onSelectionChange).toHaveBeenCalledWith(['l1']);

      await user.click(screen.getAllByLabelText('annotate.objects.removeLabel')[0]);
      expect(onDeleteMany).toHaveBeenCalledWith(['l1']);
    });

    it('unfolds the selected label properties under the chips', () => {
      render(
        <ObjectsPanel
          annotations={[...annotations, ...labels]}
          classes={labelClasses}
          selectedIds={['l2']}
          renderObjectProperties={a => <span>{`props:${a.id}`}</span>}
        />
      );
      // Only the selected label's properties render, not every label's.
      expect(screen.getByText('props:l2')).toBeInTheDocument();
      expect(screen.queryByText('props:l1')).not.toBeInTheDocument();
    });

    it('keeps a selected label out of the bulk actions', async () => {
      const user = userEvent.setup();
      const onSetHidden = vi.fn();
      const onDeleteMany = vi.fn();
      render(
        <ObjectsPanel
          annotations={[...annotations, ...labels]}
          classes={labelClasses}
          selectedIds={['a1', 'l1']}
          onSetHidden={onSetHidden}
          onDeleteMany={onDeleteMany}
        />
      );
      await user.click(screen.getByLabelText('annotate.objects.hideSelected'));
      expect(onSetHidden).toHaveBeenCalledWith(['a1'], true);

      await user.click(screen.getByLabelText('annotate.objects.deleteSelected'));
      expect(onDeleteMany).toHaveBeenCalledWith(['a1']);
    });
  });
});
